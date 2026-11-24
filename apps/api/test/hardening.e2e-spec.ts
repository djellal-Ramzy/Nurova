import { HttpStatus } from '@nestjs/common';
import request from 'supertest';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetDatabase,
  type TestContext,
} from './support/harness.js';

/** Production default (LOGIN_MAX_FAILURES). */
const LOGIN_MAX_FAILURES = 10;
const IDENTITY_CEILING = 3;
const GLOBAL_LIMIT = 2;
const ATTACKER_IP = '203.0.113.10';
const OWNER_IP = '198.51.100.20';
const WRONG_PASSWORD = 'Wrong-Pass-000';

/** Phase 0 security hardening: one describe per fix, each pinned by a test written before the fix. */
describe('Security hardening (e2e)', () => {
  let ctx: TestContext;
  const http = () => request(ctx.app.getHttpServer());

  afterEach(async () => {
    await ctx.app.close();
  });

  const failLogin = (email: string, ip: string) =>
    http()
      .post('/api/auth/login')
      .set('X-Forwarded-For', ip)
      .send({ email, password: WRONG_PASSWORD });

  const failRepeatedly = async (email: string, ip: string, times: number): Promise<void> => {
    await Array.from({ length: times }).reduce<Promise<void>>(async (previous) => {
      await previous;
      await failLogin(email, ip).expect(HttpStatus.UNAUTHORIZED);
    }, Promise.resolve());
  };

  describe('sign-in lockout cannot be used to lock someone else out', () => {
    it('blocks the attacking client but still lets the owner sign in from another address', async () => {
      ctx = await createTestApp();
      await resetDatabase(ctx.prisma);
      const owner = await createUser(ctx.prisma, { roleKey: 'owner', email: 'owner@nuvora.test' });

      await failRepeatedly(owner.email, ATTACKER_IP, LOGIN_MAX_FAILURES);

      await failLogin(owner.email, ATTACKER_IP).expect(HttpStatus.TOO_MANY_REQUESTS);
      await http()
        .post('/api/auth/login')
        .set('X-Forwarded-For', OWNER_IP)
        .send({ email: owner.email, password: owner.password })
        .expect(HttpStatus.OK);
    });

    it('still blocks an account attacked from many addresses once the per-account ceiling is reached', async () => {
      ctx = await createTestApp({ loginMaxFailuresPerIdentity: IDENTITY_CEILING });
      await resetDatabase(ctx.prisma);
      const owner = await createUser(ctx.prisma, { roleKey: 'owner', email: 'owner@nuvora.test' });

      await failLogin(owner.email, '203.0.113.1').expect(HttpStatus.UNAUTHORIZED);
      await failLogin(owner.email, '203.0.113.2').expect(HttpStatus.UNAUTHORIZED);
      await failLogin(owner.email, '203.0.113.3').expect(HttpStatus.UNAUTHORIZED);

      await http()
        .post('/api/auth/login')
        .set('X-Forwarded-For', OWNER_IP)
        .send({ email: owner.email, password: owner.password })
        .expect(HttpStatus.TOO_MANY_REQUESTS);
    });
  });

  describe('every route declares who may call it', () => {
    it('refuses product creation to a role without products.write', async () => {
      ctx = await createTestApp();
      await resetDatabase(ctx.prisma);
      const marketing = await createUser(ctx.prisma, { roleKey: 'marketing_manager', email: 'mk@nuvora.test' });
      const session = await login(ctx.app, marketing);

      await http()
        .post('/api/products')
        .set('Authorization', bearer(session))
        .send({ name: 'Lamp', slug: 'lamp' })
        .expect(HttpStatus.FORBIDDEN);
    });
  });

  describe('access denials are audited', () => {
    it('records who was refused, on which route, and which permissions were missing', async () => {
      ctx = await createTestApp();
      await resetDatabase(ctx.prisma);
      const marketing = await createUser(ctx.prisma, { roleKey: 'marketing_manager', email: 'mk@nuvora.test' });
      const session = await login(ctx.app, marketing);

      await http().get('/api/users').set('Authorization', bearer(session)).expect(HttpStatus.FORBIDDEN);

      const denial = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'auth.access_denied' } });
      expect(denial).toMatchObject({
        actorId: marketing.id,
        entityType: 'route',
        entityId: 'GET /api/users',
        after: { missing: ['users.read'] },
      });
    });
  });

  describe('global rate limit', () => {
    it('limits every route per client, not only the sign-in endpoints', async () => {
      ctx = await createTestApp({ apiRateLimitPerMinute: GLOBAL_LIMIT });
      await http().get('/api/health').expect(HttpStatus.OK);
      await http().get('/api/health').expect(HttpStatus.OK);
      await http().get('/api/health').expect(HttpStatus.TOO_MANY_REQUESTS);
    });

    it('keeps the strict sign-in limit off the other routes', async () => {
      ctx = await createTestApp({ authRateLimitPerMinute: GLOBAL_LIMIT });
      await http().get('/api/health').expect(HttpStatus.OK);
      await http().get('/api/health').expect(HttpStatus.OK);
      await http().get('/api/health').expect(HttpStatus.OK);
    });
  });

  describe('API documentation', () => {
    it('is not served when disabled (the production default)', async () => {
      ctx = await createTestApp({}, { apiDocsEnabled: false });
      await http().get('/docs').expect(HttpStatus.NOT_FOUND);
    });

    it('is served when enabled', async () => {
      ctx = await createTestApp({}, { apiDocsEnabled: true });
      await http().get('/docs').expect(HttpStatus.OK);
    });
  });
});
