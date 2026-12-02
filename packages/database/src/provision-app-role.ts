import { Buffer } from 'node:buffer';
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';

/**
 * Least-privileged role the API connects as. Run as the table owner (the
 * role that runs migrations), after every `prisma migrate deploy`: it is
 * idempotent, and re-running it applies the append-only rules to new tables.
 *
 * What the app role can do: read and write data (DML), use sequences and
 * functions. What it cannot do: DDL, TRUNCATE anything, UPDATE/DELETE
 * append-only tables, disable their triggers (only the owner can), or touch
 * the migration history. It is never a superuser, never owns anything and is
 * a member of no other role (SET ROLE would otherwise lift these limits).
 *
 * Append-only rests on the row triggers too: a hard DELETE of a user or an
 * order with history fails (ON DELETE SET NULL/CASCADE would rewrite history
 * rows), which is intended — users and orders are soft-deleted.
 *
 * Default privileges apply to tables created by the role running this
 * function, so migrations and provisioning must use the same owner role.
 */

/** Tables whose rows are history: insert and read only. */
export const APPEND_ONLY_TABLES = ['audit_logs', 'stock_movements', 'order_status_history', 'account_consents'] as const;

const MIGRATIONS_TABLE = '_prisma_migrations';
const DEFAULT_APP_ROLE = 'nuvora_app';
const TRANSACTION_TIMEOUT_MS = 30_000;

// A plain PostgreSQL role name: lowercase letter or "_", then lowercase letters, digits or "_", 63 bytes max.
// Matches "nuvora_app" and "nuvora_app_test"; rejects "Nuvora", "app-role" and "x; DROP ROLE postgres".
// https://regex101.com/?flavor=javascript&regex=%5E%5Ba-z_%5D%5Ba-z0-9_%5D%7B0%2C62%7D%24&flags=gm&testString=nuvora_app%0Anuvora_app_test%0ANuvora%0Aapp-role%0Ax%3B%20DROP%20ROLE%20postgres
const ROLE_NAME = /^[a-z_][a-z0-9_]{0,62}$/;
/** The bootstrap superuser and PostgreSQL's predefined roles. */
const isReservedRoleName = (role: string): boolean => role === 'postgres' || role.startsWith('pg_');

const MIN_PASSWORD_LENGTH = 24;

/** SCRAM-SHA-256 as PostgreSQL computes it (RFC 5802/7677), default iteration count. */
const SCRAM_ITERATIONS = 4096;
const SCRAM_SALT_BYTES = 16;
const SCRAM_KEY_BYTES = 32;

export type AppRoleOptions = {
  role?: string;
  /** Required to create the role; when omitted for an existing role, its password is left unchanged. */
  password?: string;
};

export type AppRoleResult = { role: string; created: boolean };

type Owner = Pick<PrismaClient, '$transaction'>;
type OwnerTx = Pick<Prisma.TransactionClient, '$executeRawUnsafe' | '$queryRaw'>;

/**
 * The verifier PostgreSQL stores for a password. Sending it instead of the
 * plain password keeps the password out of the server log (log_statement)
 * and out of pg_stat_activity.
 */
export const scramVerifier = (password: string, salt: Buffer = randomBytes(SCRAM_SALT_BYTES)): string => {
  const salted = pbkdf2Sync(password.normalize('NFKC'), salt, SCRAM_ITERATIONS, SCRAM_KEY_BYTES, 'sha256');
  const clientKey = createHmac('sha256', salted).update('Client Key').digest();
  const storedKey = createHash('sha256').update(clientKey).digest('base64');
  const serverKey = createHmac('sha256', salted).update('Server Key').digest('base64');
  return `SCRAM-SHA-256$${SCRAM_ITERATIONS}:${salt.toString('base64')}$${storedKey}:${serverKey}`;
};

/** Builds a statement with identifiers/literals quoted by PostgreSQL's own format(). */
const formatSql = async (tx: OwnerTx, template: string, args: readonly string[]): Promise<string> => {
  const [row] = await tx.$queryRaw<Array<{ sql: string }>>`SELECT format(${template}, VARIADIC ${args}::text[]) AS sql`;
  if (!row) throw new Error('format() returned nothing');
  return row.sql;
};

const run = async (tx: OwnerTx, template: string, ...args: string[]): Promise<void> => {
  await tx.$executeRawUnsafe(await formatSql(tx, template, args));
};

type RoleFacts = { exists: boolean; superuser: boolean; ownsObjects: boolean; isMember: boolean };

const roleFacts = async (tx: OwnerTx, role: string): Promise<RoleFacts> => {
  const [facts] = await tx.$queryRaw<RoleFacts[]>`
    SELECT r.oid IS NOT NULL AS "exists",
           coalesce(r.rolsuper, false) AS superuser,
           EXISTS (SELECT 1 FROM pg_shdepend d
                    WHERE d.refclassid = 'pg_authid'::regclass AND d.refobjid = r.oid AND d.deptype = 'o')
             OR EXISTS (SELECT 1 FROM pg_database WHERE datdba = r.oid)
             OR EXISTS (SELECT 1 FROM pg_namespace WHERE nspowner = r.oid) AS "ownsObjects",
           EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid) AS "isMember"
      FROM (SELECT ${role}::text AS name) wanted
      LEFT JOIN pg_roles r ON r.rolname = wanted.name`;
  if (!facts) throw new Error('Could not inspect the role');
  return facts;
};

/** Refuses anything that would make the "least-privileged" role a lie, or damage the owner. */
const assertSafeRole = (role: string, facts: RoleFacts): void => {
  if (facts.superuser) throw new Error(`Refusing to provision "${role}": it is a superuser`);
  if (facts.ownsObjects) throw new Error(`Refusing to provision "${role}": it owns objects (is it the migration owner?)`);
  if (facts.isMember) throw new Error(`Refusing to provision "${role}": it is a member of another role`);
};

const ROLE_ATTRIBUTES = 'LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS';

const createOrAlterRole = async (tx: OwnerTx, role: string, exists: boolean, password: string | undefined): Promise<void> => {
  if (!exists && !password) throw new Error(`A password is required to create the role "${role}"`);
  if (password !== undefined && password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`The app role password must have at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  const verb = exists ? 'ALTER' : 'CREATE';
  if (password === undefined) {
    await run(tx, `${verb} ROLE %I ${ROLE_ATTRIBUTES}`, role);
    return;
  }
  await run(tx, `${verb} ROLE %I ${ROLE_ATTRIBUTES} PASSWORD %L`, role, scramVerifier(password));
};

const applyGrants = async (tx: OwnerTx, role: string): Promise<void> => {
  const [database] = await tx.$queryRaw<Array<{ name: string }>>`SELECT current_database() AS name`;
  if (!database) throw new Error('No current database');

  await run(tx, 'GRANT CONNECT ON DATABASE %I TO %I', database.name, role);
  await run(tx, 'GRANT USAGE ON SCHEMA public TO %I', role);
  await run(tx, 'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO %I', role);
  await run(tx, 'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO %I', role);
  await run(tx, 'GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO %I', role);
  // Tables created by later migrations get the same DML grants automatically;
  // re-running this function then removes what append-only tables must not allow.
  await run(tx, 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I', role);
  await run(tx, 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO %I', role);

  await APPEND_ONLY_TABLES.reduce<Promise<void>>(async (previous, table) => {
    await previous;
    await run(tx, 'REVOKE UPDATE, DELETE, TRUNCATE ON TABLE %I FROM %I', table, role);
  }, Promise.resolve());
  await run(tx, 'REVOKE ALL ON TABLE %I FROM %I', MIGRATIONS_TABLE, role);
};

/**
 * One transaction: the role never holds the broad grants without the
 * append-only revokes, and a failure leaves everything as it was.
 */
export const provisionAppRole = async (owner: Owner, options: AppRoleOptions = {}): Promise<AppRoleResult> => {
  const role = options.role ?? DEFAULT_APP_ROLE;
  if (!ROLE_NAME.test(role)) throw new Error(`Invalid role name "${role}"`);
  if (isReservedRoleName(role)) throw new Error(`Refusing to provision "${role}": the name is reserved`);

  return owner.$transaction(
    async (tx) => {
      const facts = await roleFacts(tx, role);
      if (facts.exists) assertSafeRole(role, facts);
      await createOrAlterRole(tx, role, facts.exists, options.password);
      await applyGrants(tx, role);
      return { role, created: !facts.exists };
    },
    { timeout: TRANSACTION_TIMEOUT_MS },
  );
};
