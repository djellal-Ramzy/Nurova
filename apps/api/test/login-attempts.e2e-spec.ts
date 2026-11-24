import { HttpStatus } from '@nestjs/common';
import request from 'supertest';
import {
  createTestApp,
  createUser,
  ownerPrisma,
  resetDatabase,
  type TestContext,
} from './support/harness.js';

/** Production default (LOGIN_MAX_FAILURES). */
const LOGIN_MAX_FAILURES = 10;
const PARALLEL_ATTEMPTS = 16;
const CLIENT_IP = '203.0.113.50';
const WRONG_PASSWORD = 'Wrong-Pass-000';

/** Sign-in throttling state lives in auth_attempts, not in the audit log. */
describe('Sign-in attempts (e2e)', () => {
  let ctx: TestContext;
  const login = (email: string, password: string) =>
    request(ctx.app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', CLIENT_IP)
      .send({ email, password });

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    await ownerPrisma().$executeRawUnsafe('DELETE FROM auth_attempts');
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('records each attempt with its outcome and client key, never the e-mail', async () => {
    const user = await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'agent@nuvora.test' });
    await login(user.email, WRONG_PASSWORD).expect(HttpStatus.UNAUTHORIZED);
    await login(user.email, user.password).expect(HttpStatus.OK);

    const attempts = await ctx.prisma.authAttempt.findMany({ orderBy: { createdAt: 'asc' } });
    expect(attempts.map((attempt) => attempt.outcome)).toEqual(['failure', 'success']);
    expect(attempts[0]).toMatchObject({ clientKey: CLIENT_IP, userId: user.id, reason: 'bad_password' });
    expect(JSON.stringify(attempts)).not.toContain(user.email);
  });

  it('marks refused attempts as blocked', async () => {
    const user = await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'agent@nuvora.test' });
    await Array.from({ length: LOGIN_MAX_FAILURES }).reduce<Promise<void>>(async (previous) => {
      await previous;
      await login(user.email, WRONG_PASSWORD).expect(HttpStatus.UNAUTHORIZED);
    }, Promise.resolve());

    await login(user.email, user.password).expect(HttpStatus.TOO_MANY_REQUESTS);
    expect(await ctx.prisma.authAttempt.count({ where: { outcome: 'blocked' } })).toBe(1);
  });

  it('does not let parallel attempts slip past the limit', async () => {
    const user = await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'agent@nuvora.test' });
    const responses = await Promise.all(
      Array.from({ length: PARALLEL_ATTEMPTS }, () => login(user.email, WRONG_PASSWORD)),
    );
    const evaluated = responses.filter((response) => response.status === HttpStatus.UNAUTHORIZED);
    expect(evaluated.length).toBeLessThanOrEqual(LOGIN_MAX_FAILURES);
    expect(responses.length - evaluated.length).toBeGreaterThanOrEqual(PARALLEL_ATTEMPTS - LOGIN_MAX_FAILURES);
  });
});
