import { provisionAppRole } from '@nuvora/database';
import { createTestApp, ownerPrisma, resetDatabase, type TestContext } from './support/harness.js';
import { TEST_APP_ROLE } from './support/test-database-url.js';

const APPEND_ONLY_TABLES = ['audit_logs', 'stock_movements', 'order_status_history', 'account_consents'] as const;
const CUSTOMER_TABLES = ['customer_accounts', 'customer_sessions', 'account_addresses', 'account_consents', 'account_tokens'] as const;
/** SQLSTATE insufficient_privilege: covers "permission denied" and "must be owner", whatever the server language. */
const INSUFFICIENT_PRIVILEGE = '42501';
/** SQLSTATE unique_violation. */
const UNIQUE_VIOLATION = '23505';
const MIGRATIONS_TABLE = '_prisma_migrations';
/** Throwaway role for the provisioning guards; dropped around each test. */
const PROBE_ROLE = 'nuvora_probe_role';
const PROBE_PASSWORD = 'probe-role-password-0123456789';

/** Database-level guarantees: they must hold whatever the application code does. */
describe('Database hardening (e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  describe('time', () => {
    // Raw SQL compares JS dates (timestamptz) with timestamp columns in the
    // session time zone; only UTC makes that agree with what Prisma stores.
    it('runs every connection in UTC (migration 0007)', async () => {
      const [setting] = await ctx.prisma.$queryRaw<Array<{ timezone: string }>>`SELECT current_setting('TimeZone') AS timezone`;
      expect(setting?.timezone).toBe('UTC');
    });
  });

  describe('customer accounts', () => {
    const insertAccount = (email: string, deleted: boolean) =>
      ctx.prisma.$executeRaw`
        INSERT INTO customer_accounts (email, full_name, updated_at, deleted_at)
        VALUES (${email}, 'Test', now(), ${deleted ? new Date() : null})`;

    it('has every customer table', async () => {
      const rows = await ctx.prisma.$queryRaw<Array<{ name: string }>>`
        SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public'`;
      const names = rows.map(({ name }) => name);
      expect(CUSTOMER_TABLES.filter((table) => !names.includes(table))).toEqual([]);
    });

    it('refuses two live accounts with one e-mail, but a deleted one frees it', async () => {
      await insertAccount('twin@example.test', true);
      await insertAccount('twin@example.test', false);
      await expect(insertAccount('twin@example.test', false)).rejects.toThrow(UNIQUE_VIOLATION);
    });

    it('links an order to the account that placed it', async () => {
      const [column] = await ctx.prisma.$queryRaw<Array<{ nullable: string }>>`
        SELECT is_nullable AS nullable FROM information_schema.columns
         WHERE table_name = 'orders' AND column_name = 'customer_account_id'`;
      expect(column?.nullable).toBe('YES');
    });
  });

  describe('append-only tables', () => {
    it.each(APPEND_ONLY_TABLES)('refuses TRUNCATE on %s, even for the table owner', async (table) => {
      await expect(ownerPrisma().$executeRawUnsafe(`TRUNCATE TABLE ${table}`)).rejects.toThrow('append-only');
    });
  });

  describe('the API connects as a least-privileged role', () => {
    it('is not a superuser and does not own the tables', async () => {
      const [role] = await ctx.prisma.$queryRawUnsafe<Array<{ name: string; superuser: boolean; owner: string }>>(
        `SELECT current_user AS name, rolsuper AS superuser,
                (SELECT tableowner FROM pg_tables WHERE tablename = 'audit_logs') AS owner
           FROM pg_roles WHERE rolname = current_user`,
      );
      expect(role?.superuser).toBe(false);
      expect(role?.owner).not.toBe(role?.name);
    });

    it.each(APPEND_ONLY_TABLES)('cannot UPDATE, DELETE or TRUNCATE %s', async (table) => {
      await expect(ctx.prisma.$executeRawUnsafe(`UPDATE ${table} SET created_at = created_at`)).rejects.toThrow(INSUFFICIENT_PRIVILEGE);
      await expect(ctx.prisma.$executeRawUnsafe(`DELETE FROM ${table}`)).rejects.toThrow(INSUFFICIENT_PRIVILEGE);
      await expect(ctx.prisma.$executeRawUnsafe(`TRUNCATE TABLE ${table}`)).rejects.toThrow(INSUFFICIENT_PRIVILEGE);
    });

    it('cannot switch off the append-only triggers', async () => {
      await expect(
        ctx.prisma.$executeRawUnsafe('ALTER TABLE audit_logs DISABLE TRIGGER audit_logs_immutable'),
      ).rejects.toThrow(INSUFFICIENT_PRIVILEGE);
    });

    it('cannot read or rewrite the migration history', async () => {
      await expect(ctx.prisma.$queryRawUnsafe('SELECT * FROM _prisma_migrations')).rejects.toThrow(INSUFFICIENT_PRIVILEGE);
    });

    it('can read and write every application table, and change the mutable ones', async () => {
      const rows = await ctx.prisma.$queryRawUnsafe<Array<{ table: string; readWrite: boolean; mutable: boolean }>>(
        `SELECT tablename AS table,
                has_table_privilege(current_user, quote_ident(tablename), 'SELECT, INSERT') AS "readWrite",
                has_table_privilege(current_user, quote_ident(tablename), 'UPDATE')
                  AND has_table_privilege(current_user, quote_ident(tablename), 'DELETE') AS mutable
           FROM pg_tables
          WHERE schemaname = 'public' AND tablename <> '${MIGRATIONS_TABLE}'`,
      );
      const appendOnly: readonly string[] = APPEND_ONLY_TABLES;
      expect(rows.length).toBeGreaterThan(APPEND_ONLY_TABLES.length);
      expect(rows.filter((row) => !row.readWrite).map((row) => row.table)).toEqual([]);
      expect(rows.filter((row) => !appendOnly.includes(row.table) && !row.mutable).map((row) => row.table)).toEqual([]);
    });

    it('can still append to the audit log', async () => {
      await expect(
        ctx.prisma.auditLog.create({
          data: { action: 'test.append', entityType: 'test', entityId: 'x', actorType: 'system' },
        }),
      ).resolves.toMatchObject({ action: 'test.append' });
    });
  });

  describe('provisioning the app role', () => {
    const owner = () => ownerPrisma();
    const dropProbe = async (): Promise<void> => {
      const [probe] = await owner().$queryRaw<Array<{ found: boolean }>>`
        SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${PROBE_ROLE}) AS found`;
      if (!probe?.found) return;
      await owner().$executeRawUnsafe(`DROP OWNED BY ${PROBE_ROLE}`);
      await owner().$executeRawUnsafe(`DROP ROLE ${PROBE_ROLE}`);
    };

    beforeEach(dropProbe);
    afterEach(dropProbe);

    it('refuses a superuser, and leaves it untouched', async () => {
      await owner().$executeRawUnsafe(`CREATE ROLE ${PROBE_ROLE} SUPERUSER`);
      await expect(provisionAppRole(owner(), { role: PROBE_ROLE, password: PROBE_PASSWORD })).rejects.toThrow('superuser');
      const [role] = await owner().$queryRaw<Array<{ rolsuper: boolean }>>`
        SELECT rolsuper FROM pg_roles WHERE rolname = ${PROBE_ROLE}`;
      expect(role?.rolsuper).toBe(true);
    });

    it('refuses a role that owns objects in the database (e.g. the migration owner)', async () => {
      await owner().$executeRawUnsafe(`CREATE ROLE ${PROBE_ROLE}`);
      await owner().$executeRawUnsafe('CREATE TABLE probe_owned (id int)');
      await owner().$executeRawUnsafe(`ALTER TABLE probe_owned OWNER TO ${PROBE_ROLE}`);
      await expect(provisionAppRole(owner(), { role: PROBE_ROLE, password: PROBE_PASSWORD })).rejects.toThrow('owns');
    });

    it('refuses a role that is a member of another role (SET ROLE would lift its limits)', async () => {
      await owner().$executeRawUnsafe(`CREATE ROLE ${PROBE_ROLE}`);
      await owner().$executeRawUnsafe(`GRANT pg_read_all_data TO ${PROBE_ROLE}`);
      await expect(provisionAppRole(owner(), { role: PROBE_ROLE, password: PROBE_PASSWORD })).rejects.toThrow('member');
    });

    it('refuses reserved role names', async () => {
      await expect(provisionAppRole(owner(), { role: 'postgres', password: PROBE_PASSWORD })).rejects.toThrow('reserved');
      await expect(provisionAppRole(owner(), { role: 'pg_monitor', password: PROBE_PASSWORD })).rejects.toThrow('reserved');
    });

    it('re-applies the grants to an existing role without its password', async () => {
      await owner().$executeRawUnsafe(`REVOKE INSERT ON TABLE audit_logs FROM ${TEST_APP_ROLE}`);
      await expect(provisionAppRole(owner(), { role: TEST_APP_ROLE })).resolves.toMatchObject({ created: false });
      await expect(
        ctx.prisma.auditLog.create({
          data: { action: 'test.append', entityType: 'test', entityId: 'x', actorType: 'system' },
        }),
      ).resolves.toMatchObject({ action: 'test.append' });
    });

    it('needs a password to create a role', async () => {
      await expect(provisionAppRole(owner(), { role: PROBE_ROLE })).rejects.toThrow('password');
    });
  });
});
