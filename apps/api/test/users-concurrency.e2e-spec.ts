import { HttpStatus } from '@nestjs/common';
import request from 'supertest';
import { bearer, createTestApp, createUser, login, ownerPrisma, resetDatabase, roleIdOf, type TestContext } from './support/harness.js';

/** Long enough for the API request to reach the database while the row is locked. */
const HOLD_LOCK_MS = 400;
const TRANSACTION_TIMEOUT_MS = 5_000;
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Privilege checks must see the target as it is when the change is written,
 * not as it was a moment before: a target promoted meanwhile must be refused.
 */
describe('User management under concurrency (e2e)', () => {
  let ctx: TestContext;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('refuses to deactivate a user promoted to owner while the request was in flight', async () => {
    const admin = await createUser(ctx.prisma, { roleKey: 'administrator', email: 'admin@nuvora.test' });
    await createUser(ctx.prisma, { roleKey: 'owner', email: 'owner@nuvora.test' });
    const target = await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'agent@nuvora.test' });
    const adminSession = await login(ctx.app, admin);
    const ownerRoleId = await roleIdOf(ctx.prisma, 'owner');

    let pending: Promise<request.Response> | undefined;
    await ownerPrisma().$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${target.id}::uuid FOR UPDATE`;
        await tx.user.update({ where: { id: target.id }, data: { roleId: ownerRoleId } });
        // Sent now, awaited after commit: it reaches the database while the row is locked.
        pending = (async () =>
          http()
            .patch(`/api/users/${target.id}/status`)
            .set('Authorization', bearer(adminSession))
            .send({ isActive: false }))();
        await wait(HOLD_LOCK_MS);
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );

    const response = await pending;
    expect(response?.status).toBe(HttpStatus.FORBIDDEN);
    const after = await ctx.prisma.user.findUniqueOrThrow({ where: { id: target.id } });
    expect(after.isActive).toBe(true);
  });
});
