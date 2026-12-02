import { HttpStatus } from '@nestjs/common';
import request from 'supertest';
import { bearer, createTestApp, createUser, login, ownerPrisma, resetDatabase, roleIdOf, type TestContext } from './support/harness.js';
import { TEST_APP_ROLE } from './support/test-database-url.js';

const TRANSACTION_TIMEOUT_MS = 10_000;
const POLL_INTERVAL_MS = 25;
const LOCK_WAIT_DEADLINE_MS = 5_000;
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Resolves once a connection of the API under test is blocked on a row lock. */
const apiWaitingOnLock = async (deadline = Date.now() + LOCK_WAIT_DEADLINE_MS): Promise<void> => {
  const [row] = await ownerPrisma().$queryRaw<Array<{ waiting: number }>>`
    SELECT count(*)::int AS waiting FROM pg_stat_activity
     WHERE usename = ${TEST_APP_ROLE} AND wait_event_type = 'Lock'`;
  if (row && row.waiting > 0) return;
  if (Date.now() > deadline) throw new Error('The API request never waited on the row lock');
  await wait(POLL_INTERVAL_MS);
  return apiWaitingOnLock(deadline);
};

/**
 * Privilege checks and side effects must follow the target as it is when the
 * change is written, not as it was a moment before. Each test holds the
 * target row locked (as the owner) while changing it, sends the API request,
 * waits until that request is actually blocked on the lock, then commits.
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

  /** Runs `change` on the locked target row and sends `send()` while the lock is held. */
  const raceAgainst = async (
    targetId: string,
    change: (tx: Parameters<Parameters<ReturnType<typeof ownerPrisma>['$transaction']>[0]>[0]) => Promise<unknown>,
    send: () => Promise<request.Response>,
  ): Promise<request.Response> => {
    let pending: Promise<request.Response> | undefined;
    await ownerPrisma().$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${targetId}::uuid FOR UPDATE`;
        await change(tx);
        pending = send();
        await apiWaitingOnLock();
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
    if (!pending) throw new Error('request not sent');
    return pending;
  };

  it('refuses to deactivate a user promoted to owner while the request was in flight', async () => {
    const admin = await createUser(ctx.prisma, { roleKey: 'administrator', email: 'admin@nuvora.test' });
    await createUser(ctx.prisma, { roleKey: 'owner', email: 'owner@nuvora.test' });
    const target = await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'agent@nuvora.test' });
    const adminSession = await login(ctx.app, admin);
    const ownerRoleId = await roleIdOf(ctx.prisma, 'owner');

    const response = await raceAgainst(
      target.id,
      (tx) => tx.user.update({ where: { id: target.id }, data: { roleId: ownerRoleId } }),
      async () =>
        http().patch(`/api/users/${target.id}/status`).set('Authorization', bearer(adminSession)).send({ isActive: false }),
    );

    expect(response.status).toBe(HttpStatus.FORBIDDEN);
    const after = await ctx.prisma.user.findUniqueOrThrow({ where: { id: target.id } });
    expect(after.isActive).toBe(true);
  });

  it('revokes sessions when the e-mail changes, judged against the e-mail at write time', async () => {
    const admin = await createUser(ctx.prisma, { roleKey: 'administrator', email: 'admin@nuvora.test' });
    const target = await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'first@nuvora.test' });
    const targetSession = await login(ctx.app, target);
    const adminSession = await login(ctx.app, admin);

    // Meanwhile the e-mail becomes second@; the request sets it back to first@, a real change.
    const response = await raceAgainst(
      target.id,
      (tx) => tx.user.update({ where: { id: target.id }, data: { email: 'second@nuvora.test' } }),
      async () =>
        http().patch(`/api/users/${target.id}`).set('Authorization', bearer(adminSession)).send({ email: target.email }),
    );

    expect(response.status).toBe(HttpStatus.OK);
    const session = await ctx.prisma.session.findUniqueOrThrow({ where: { id: targetSession.body.user.sessionId } });
    expect(session.revokedReason).toBe('email_changed');
  });
});
