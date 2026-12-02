import { HttpStatus } from '@nestjs/common';
import request from 'supertest';
import {
  bearer,
  createTestApp,
  createUser,
  login,
  resetDatabase,
  type TestContext,
  type TestUser,
} from './support/harness.js';

/** Production default (LOGIN_MAX_FAILURES). */
const LOGIN_MAX_FAILURES = 10;
const IDENTITY_CEILING = 3;
const STRICT_LIMIT = 2;
const ATTACKER_IP = '203.0.113.10';
const OWNER_IP = '198.51.100.20';
const NEVER_SEEN_IP = '192.0.2.77';
const WRONG_PASSWORD = 'Wrong-Pass-000';
/** One IPv6 /64 hands out as many addresses as an attacker wants. */
const ATTACKER_IPV6_PREFIX = '2001:db8:aaaa:1::';
const HEX_RADIX = 16;

/** Phase 0 security hardening: one describe per fix, each pinned by a test written before the fix. */
describe('Security hardening (e2e)', () => {
  let ctx: TestContext | undefined;
  const http = () => {
    if (!ctx) throw new Error('test app not started');
    return request(ctx.app.getHttpServer());
  };

  afterEach(async () => {
    await ctx?.app.close();
    ctx = undefined;
  });

  const startWithOwner = async (
    overrides: Parameters<typeof createTestApp>[0] = {},
  ): Promise<TestUser> => {
    ctx = await createTestApp(overrides);
    await resetDatabase(ctx.prisma);
    return createUser(ctx.prisma, { roleKey: 'owner', email: 'owner@nuvora.test' });
  };

  const loginFrom = (ip: string, email: string, password: string) =>
    http().post('/api/auth/login').set('X-Forwarded-For', ip).send({ email, password });

  const failRepeatedly = async (email: string, ips: readonly string[]): Promise<void> => {
    await ips.reduce<Promise<void>>(async (previous, ip) => {
      await previous;
      await loginFrom(ip, email, WRONG_PASSWORD).expect(HttpStatus.UNAUTHORIZED);
    }, Promise.resolve());
  };

  const sameAddress = (ip: string, times: number): string[] => Array.from({ length: times }, () => ip);

  describe('sign-in lockout cannot be used to lock someone else out', () => {
    it('blocks the attacking client but still lets the owner sign in from another address', async () => {
      const owner = await startWithOwner();
      await failRepeatedly(owner.email, sameAddress(ATTACKER_IP, LOGIN_MAX_FAILURES));

      await loginFrom(ATTACKER_IP, owner.email, WRONG_PASSWORD).expect(HttpStatus.TOO_MANY_REQUESTS);
      await loginFrom(OWNER_IP, owner.email, owner.password).expect(HttpStatus.OK);
    });

    it('treats addresses of one IPv6 /64 as a single client', async () => {
      const owner = await startWithOwner();
      const rotating = Array.from(
        { length: LOGIN_MAX_FAILURES },
        (_, index) => `${ATTACKER_IPV6_PREFIX}${(index + 1).toString(HEX_RADIX)}`,
      );
      await failRepeatedly(owner.email, rotating);

      await loginFrom(`${ATTACKER_IPV6_PREFIX}ffff`, owner.email, owner.password).expect(
        HttpStatus.TOO_MANY_REQUESTS,
      );
    });

    it('keeps an address blocked when the owner signs in from elsewhere', async () => {
      const owner = await startWithOwner();
      await failRepeatedly(owner.email, sameAddress(ATTACKER_IP, LOGIN_MAX_FAILURES));

      await loginFrom(OWNER_IP, owner.email, owner.password).expect(HttpStatus.OK);
      await loginFrom(ATTACKER_IP, owner.email, WRONG_PASSWORD).expect(HttpStatus.TOO_MANY_REQUESTS);
    });

    it('stops a distributed attack at the per-account ceiling, except from addresses the owner already used', async () => {
      const owner = await startWithOwner({ loginMaxFailuresPerIdentity: IDENTITY_CEILING });
      await loginFrom(OWNER_IP, owner.email, owner.password).expect(HttpStatus.OK);

      await failRepeatedly(owner.email, ['203.0.113.1', '203.0.113.2', '203.0.113.3']);

      await loginFrom(NEVER_SEEN_IP, owner.email, owner.password).expect(HttpStatus.TOO_MANY_REQUESTS);
      await loginFrom(OWNER_IP, owner.email, owner.password).expect(HttpStatus.OK);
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

    it('writes one row per user and route per minute, not one per request', async () => {
      ctx = await createTestApp();
      await resetDatabase(ctx.prisma);
      const marketing = await createUser(ctx.prisma, { roleKey: 'marketing_manager', email: 'mk@nuvora.test' });
      const session = await login(ctx.app, marketing);

      await http().get('/api/users').set('Authorization', bearer(session)).expect(HttpStatus.FORBIDDEN);
      await http().get('/api/users').set('Authorization', bearer(session)).expect(HttpStatus.FORBIDDEN);
      await http().get('/api/roles').set('Authorization', bearer(session)).expect(HttpStatus.FORBIDDEN);

      const rows = await ctx.prisma.auditLog.findMany({
        where: { action: 'auth.access_denied' },
        select: { entityId: true },
        orderBy: { id: 'asc' },
      });
      expect(rows.map((row) => row.entityId)).toEqual(['GET /api/users', 'GET /api/roles']);
    });
  });

  describe('global rate limit', () => {
    it('limits a client across all routes together, not per route', async () => {
      ctx = await createTestApp({ apiRateLimitPerMinute: STRICT_LIMIT });
      await http().get('/api').expect(HttpStatus.OK);
      await http().get('/api/products').expect(HttpStatus.UNAUTHORIZED);
      await http().get('/api').expect(HttpStatus.TOO_MANY_REQUESTS);
    });

    it('never throttles the health check (load balancers poll it)', async () => {
      ctx = await createTestApp({ apiRateLimitPerMinute: STRICT_LIMIT });
      await http().get('/api/health').expect(HttpStatus.OK);
      await http().get('/api/health').expect(HttpStatus.OK);
      await http().get('/api/health').expect(HttpStatus.OK);
    });

    it('keeps the strict sign-in limit off the other routes', async () => {
      ctx = await createTestApp({ authRateLimitPerMinute: STRICT_LIMIT });
      await http().get('/api').expect(HttpStatus.OK);
      await http().get('/api').expect(HttpStatus.OK);
      await http().get('/api').expect(HttpStatus.OK);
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
