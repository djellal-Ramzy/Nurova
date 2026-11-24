import type { PrismaClient } from '@prisma/client';

/**
 * Least-privileged role the API connects as. Run as the table owner (the
 * role that runs migrations), after every `prisma migrate deploy`: it is
 * idempotent, and re-running it applies the append-only rules to new tables.
 *
 * What the app role can do: read and write data (DML), use sequences and
 * functions. What it cannot do: DDL, TRUNCATE anything, UPDATE/DELETE
 * append-only tables, disable their triggers (only the owner can), or touch
 * the migration history. It is never a superuser.
 */

/** Tables whose rows are history: insert and read only. */
export const APPEND_ONLY_TABLES = ['audit_logs', 'stock_movements', 'order_status_history'] as const;

const MIGRATIONS_TABLE = '_prisma_migrations';
const DEFAULT_APP_ROLE = 'nuvora_app';

// A plain PostgreSQL role name: lowercase letter or "_", then lowercase letters, digits or "_", 63 bytes max.
// Matches "nuvora_app" and "nuvora_app_test"; rejects "Nuvora", "app-role" and "x; DROP ROLE postgres".
// https://regex101.com/?flavor=javascript&regex=%5E%5Ba-z_%5D%5Ba-z0-9_%5D%7B0%2C62%7D%24&flags=gm&testString=nuvora_app%0Anuvora_app_test%0ANuvora%0Aapp-role%0Ax%3B%20DROP%20ROLE%20postgres
const ROLE_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

const MIN_PASSWORD_LENGTH = 24;

export type AppRoleOptions = {
  role?: string;
  password: string;
};

export type AppRoleResult = { role: string; created: boolean };

type Owner = Pick<PrismaClient, '$executeRawUnsafe' | '$queryRaw'>;

/** Builds a statement with identifiers/literals quoted by PostgreSQL's own format(). */
const formatSql = async (owner: Owner, template: string, ...args: string[]): Promise<string> => {
  const [row] = await owner.$queryRaw<Array<{ sql: string }>>`SELECT format(${template}, VARIADIC ${args}::text[]) AS sql`;
  if (!row) throw new Error('format() returned nothing');
  return row.sql;
};

const run = async (owner: Owner, template: string, ...args: string[]): Promise<void> => {
  await owner.$executeRawUnsafe(await formatSql(owner, template, ...args));
};

export const provisionAppRole = async (owner: Owner, options: AppRoleOptions): Promise<AppRoleResult> => {
  const role = options.role ?? DEFAULT_APP_ROLE;
  if (!ROLE_NAME.test(role)) throw new Error(`Invalid role name "${role}"`);
  if (options.password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`The app role password must have at least ${MIN_PASSWORD_LENGTH} characters`);
  }

  const [existing] = await owner.$queryRaw<Array<{ exists: boolean }>>`
    SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${role}) AS exists`;
  const created = !existing?.exists;

  await run(
    owner,
    created
      ? 'CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD %L'
      : 'ALTER ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD %L',
    role,
    options.password,
  );

  const [database] = await owner.$queryRaw<Array<{ name: string }>>`SELECT current_database() AS name`;
  if (!database) throw new Error('No current database');

  await run(owner, 'GRANT CONNECT ON DATABASE %I TO %I', database.name, role);
  await run(owner, 'GRANT USAGE ON SCHEMA public TO %I', role);
  await run(owner, 'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO %I', role);
  await run(owner, 'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO %I', role);
  await run(owner, 'GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO %I', role);
  // Tables created by later migrations get the same DML grants automatically;
  // re-running this function then removes what append-only tables must not allow.
  await run(owner, 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I', role);
  await run(owner, 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO %I', role);

  await Promise.all(
    APPEND_ONLY_TABLES.map((table) => run(owner, 'REVOKE UPDATE, DELETE, TRUNCATE ON TABLE %I FROM %I', table, role)),
  );
  await run(owner, 'REVOKE ALL ON TABLE %I FROM %I', MIGRATIONS_TABLE, role);

  return { role, created };
};
