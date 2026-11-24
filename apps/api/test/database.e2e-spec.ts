import { createTestApp, ownerPrisma, resetDatabase, type TestContext } from './support/harness.js';

const APPEND_ONLY_TABLES = ['audit_logs', 'stock_movements', 'order_status_history'] as const;
/** SQLSTATE insufficient_privilege: covers "permission denied" and "must be owner", whatever the server language. */
const INSUFFICIENT_PRIVILEGE = '42501';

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

    it('can still append to the audit log', async () => {
      await expect(
        ctx.prisma.auditLog.create({
          data: { action: 'test.append', entityType: 'test', entityId: 'x', actorType: 'system' },
        }),
      ).resolves.toMatchObject({ action: 'test.append' });
    });
  });
});
