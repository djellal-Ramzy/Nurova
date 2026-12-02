import { HttpStatus } from '@nestjs/common';
import request from 'supertest';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

const REQUEST_ID = 'req-7f3a9c.01';
const USER_AGENT = 'Mozilla/5.0 (Nuvora e2e)';
const MAX_REQUEST_ID_LENGTH = 64;

// A request id safe to store and log: 1–64 of letters, digits, ".", "_", "-".
// Matches "req-7f3a9c.01"; rejects 'x"; DROP TABLE audit_logs; --' and a 65-character id.
// https://regex101.com/?flavor=javascript&regex=%5E%5BA-Za-z0-9._-%5D%7B1%2C64%7D%24&flags=gm&testString=req-7f3a9c.01%0Ax%22%3B%20DROP%20TABLE%20audit_logs%3B%20--
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{1,64}$/;

/** Every audit row says which request wrote it, from which client, and how it ended. */
describe('Audit context (e2e)', () => {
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

  it('stamps the request id, user agent and outcome on the rows a request writes', async () => {
    const user = await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'a@nuvora.test' });
    const response = await http()
      .post('/api/auth/login')
      .set('X-Request-Id', REQUEST_ID)
      .set('User-Agent', USER_AGENT)
      .send({ email: user.email, password: user.password })
      .expect(HttpStatus.OK);

    expect(response.headers['x-request-id']).toBe(REQUEST_ID);
    const row = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'auth.login_succeeded' } });
    expect(row).toMatchObject({ requestId: REQUEST_ID, userAgent: USER_AGENT, outcome: 'success' });
  });

  it('generates an id when the client sends none, and replaces one that is not safe to store', async () => {
    const generated = await http().get('/api/health').expect(HttpStatus.OK);
    const forged = await http().get('/api/health').set('X-Request-Id', 'x"; DROP TABLE audit_logs; --').expect(HttpStatus.OK);
    const tooLong = await http().get('/api/health').set('X-Request-Id', 'a'.repeat(MAX_REQUEST_ID_LENGTH + 1)).expect(HttpStatus.OK);

    [generated, forged, tooLong].forEach((response) => {
      const id: unknown = response.headers['x-request-id'];
      expect(typeof id).toBe('string');
      expect(String(id)).toMatch(SAFE_REQUEST_ID);
    });
    expect(forged.headers['x-request-id']).not.toContain('DROP');
  });

  it('records failure and denial outcomes', async () => {
    const marketing = await createUser(ctx.prisma, { roleKey: 'marketing_manager', email: 'mk@nuvora.test' });
    await http().post('/api/auth/login').send({ email: marketing.email, password: 'Wrong-Pass-000' }).expect(HttpStatus.UNAUTHORIZED);
    const session = await login(ctx.app, marketing);
    await http().get('/api/users').set('Authorization', bearer(session)).expect(HttpStatus.FORBIDDEN);

    const outcomes = await ctx.prisma.auditLog.findMany({
      where: { action: { in: ['auth.login_failed', 'auth.access_denied'] } },
      select: { action: true, outcome: true },
      orderBy: { id: 'asc' },
    });
    expect(outcomes).toEqual([
      { action: 'auth.login_failed', outcome: 'failure' },
      { action: 'auth.access_denied', outcome: 'denied' },
    ]);
  });
});
