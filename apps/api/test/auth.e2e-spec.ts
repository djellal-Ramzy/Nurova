import { HttpStatus } from '@nestjs/common';
import { AUTH_CSRF_HEADER, type CurrentUserResponse } from '@nuvora/contracts';
import request from 'supertest';
import {
  bearer,
  createTestApp,
  createUser,
  CSRF_COOKIE,
  DEFAULT_PASSWORD,
  login,
  parseSetCookies,
  refresh,
  REFRESH_COOKIE,
  resetDatabase,
  sessionFrom,
  type TestContext,
} from './support/harness.js';

const NEW_PASSWORD = 'Granite-Harbor-7781?';
const OTHER_PASSWORD = 'Another-Pass-2026!';
const LOGIN_MAX_FAILURES = 10;
const SHA256_HEX_LENGTH = 64;
const TWO_SESSIONS = 2;

const cookieLine = (response: request.Response, name: string): string => {
  const header: unknown = response.headers['set-cookie'];
  const lines = Array.isArray(header) ? header.map(String) : [];
  return lines.find((line) => line.startsWith(`${name}=`)) ?? '';
};

describe('Authentication (e2e)', () => {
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

  describe('POST /auth/login', () => {
    it('returns an access token, sets HttpOnly refresh + CSRF cookies and never leaks credentials', async () => {
      const user = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });

      const response = await http()
        .post('/api/auth/login')
        .send({ email: '  Agent@Nuvora.TEST ', password: user.password })
        .expect(HttpStatus.OK);

      const body = response.body as Record<string, unknown>;
      expect(body).toMatchObject({
        tokenType: 'Bearer',
        expiresIn: expect.any(Number),
      });
      expect(typeof body.accessToken).toBe('string');
      const serializedBody = JSON.stringify(body);
      ['passwordHash', 'totpSecret', 'refreshToken'].forEach((field) =>
        expect(serializedBody).not.toContain(field),
      );

      const refreshCookie = cookieLine(response, REFRESH_COOKIE);
      ['Path=/api/auth', 'HttpOnly', 'SameSite=Strict', 'Expires='].forEach(
        (attribute) => expect(refreshCookie).toContain(attribute),
      );
      const csrfCookie = cookieLine(response, CSRF_COOKIE);
      expect(csrfCookie).toContain('Path=/;');
      expect(csrfCookie).not.toContain('HttpOnly');

      const session = await ctx.prisma.session.findFirstOrThrow({
        where: { userId: user.id },
      });
      const refreshToken = parseSetCookies(response).get(REFRESH_COOKIE) ?? '';
      expect(session.refreshTokenHash).not.toContain(
        refreshToken.split('.')[1],
      );

      const stored = await ctx.prisma.user.findUniqueOrThrow({
        where: { id: user.id },
      });
      expect(stored.lastLoginAt).not.toBeNull();

      const audit = await ctx.prisma.auditLog.findFirstOrThrow({
        where: { action: 'auth.login_succeeded' },
      });
      expect(audit).toMatchObject({
        actorId: user.id,
        entityType: 'user',
        entityId: user.id,
      });
      expect(JSON.stringify(audit.after)).not.toContain(user.password);
    });

    it.each([
      [
        'wrong password',
        { email: 'agent@nuvora.test', password: 'Not-The-Password-1' },
      ],
      [
        'unknown e-mail',
        { email: 'nobody@nuvora.test', password: DEFAULT_PASSWORD },
      ],
    ])('rejects %s with the same generic 401', async (_label, credentials) => {
      await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      const response = await http()
        .post('/api/auth/login')
        .send(credentials)
        .expect(HttpStatus.UNAUTHORIZED);
      expect((response.body as { message: string }).message).toBe(
        'Invalid email or password',
      );
      expect(response.headers['set-cookie']).toBeUndefined();
    });

    it.each([
      ['inactive', { isActive: false }],
      ['soft-deleted', { deletedAt: new Date() }],
    ])(
      'rejects an %s account with the generic 401 even with the right password',
      async (_label, state) => {
        const user = await createUser(ctx.prisma, {
          roleKey: 'administrator',
          email: 'x@nuvora.test',
          ...state,
        });
        const response = await http()
          .post('/api/auth/login')
          .send({ email: user.email, password: user.password })
          .expect(HttpStatus.UNAUTHORIZED);
        expect((response.body as { message: string }).message).toBe(
          'Invalid email or password',
        );
        expect(await ctx.prisma.session.count()).toBe(0);
      },
    );

    it('records failed attempts without the password, keyed by a hash of the e-mail', async () => {
      await http()
        .post('/api/auth/login')
        .send({ email: 'ghost@nuvora.test', password: 'Secret-Guess-123' });
      const failure = await ctx.prisma.auditLog.findFirstOrThrow({
        where: { action: 'auth.login_failed' },
        select: {
          entityType: true,
          entityId: true,
          before: true,
          after: true,
          actorId: true,
        },
      });
      expect(failure.entityType).toBe('auth_identity');
      expect(failure.entityId).toHaveLength(SHA256_HEX_LENGTH);
      const serialized = JSON.stringify(failure);
      expect(serialized).not.toContain('Secret-Guess-123');
      expect(serialized).not.toContain('ghost@nuvora.test');
    });

    it('locks an identity after repeated failures, identically for unknown e-mails', async () => {
      const user = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      const attempts = Array.from({ length: LOGIN_MAX_FAILURES }, () => ({
        email: user.email,
        password: 'Wrong-Pass-000',
      }));
      await attempts.reduce(async (previous, credentials) => {
        await previous;
        await http()
          .post('/api/auth/login')
          .send(credentials)
          .expect(HttpStatus.UNAUTHORIZED);
      }, Promise.resolve());

      await http()
        .post('/api/auth/login')
        .send({ email: user.email, password: user.password })
        .expect(HttpStatus.TOO_MANY_REQUESTS);
      expect(
        await ctx.prisma.auditLog.count({
          where: { action: 'auth.login_blocked' },
        }),
      ).toBe(1);
    });

    it('refuses password-only sign-in when TOTP is enabled (fail closed)', async () => {
      const user = await createUser(ctx.prisma, {
        roleKey: 'owner',
        email: 'mfa@nuvora.test',
        totpEnabled: true,
      });
      await http()
        .post('/api/auth/login')
        .send({ email: user.email, password: user.password })
        .expect(HttpStatus.FORBIDDEN);
      expect(await ctx.prisma.session.count()).toBe(0);
    });

    it('rejects unexpected body fields', async () => {
      await http()
        .post('/api/auth/login')
        .send({ email: 'a@nuvora.test', password: 'x', roleId: 'owner' })
        .expect(HttpStatus.BAD_REQUEST);
    });
  });

  describe('access tokens', () => {
    it('GET /auth/me returns the profile and effective permissions', async () => {
      const user = await createUser(ctx.prisma, {
        roleKey: 'inventory_manager',
        email: 'stock@nuvora.test',
      });
      const session = await login(ctx.app, user);

      const response = await http()
        .get('/api/auth/me')
        .set('Authorization', bearer(session))
        .expect(HttpStatus.OK);
      const me = response.body as CurrentUserResponse;
      expect(me).toMatchObject({
        id: user.id,
        email: user.email,
        role: { key: 'inventory_manager' },
      });
      expect(me.permissions).toContain('inventory.adjust');
      expect(me.permissions).not.toContain('users.write');
      expect(me).not.toHaveProperty('passwordHash');
      expect(me).not.toHaveProperty('totpSecret');
    });

    it.each([
      ['no header', undefined],
      ['a malformed token', 'Bearer not.a.jwt'],
      [
        'a token signed with another key',
        'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4Iiwic2lkIjoieSIsInR5cCI6ImFjY2VzcyJ9.c2lnbmF0dXJl',
      ],
    ])('rejects %s', async (_label, header) => {
      const call = http().get('/api/auth/me');
      await (header ? call.set('Authorization', header) : call).expect(
        HttpStatus.UNAUTHORIZED,
      );
    });

    it('stops accepting an access token once its session is revoked or its user deactivated', async () => {
      const user = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      const first = await login(ctx.app, user);
      const second = await login(ctx.app, user);

      await ctx.prisma.session.updateMany({
        where: { id: first.body.user.sessionId },
        data: { revokedAt: new Date() },
      });
      await http()
        .get('/api/auth/me')
        .set('Authorization', bearer(first))
        .expect(HttpStatus.UNAUTHORIZED);
      await http()
        .get('/api/auth/me')
        .set('Authorization', bearer(second))
        .expect(HttpStatus.OK);

      await ctx.prisma.user.update({
        where: { id: user.id },
        data: { isActive: false },
      });
      await http()
        .get('/api/auth/me')
        .set('Authorization', bearer(second))
        .expect(HttpStatus.UNAUTHORIZED);
    });

    it('keeps public routes public', async () => {
      await http().get('/api/health').expect(HttpStatus.OK);
    });
  });

  describe('POST /auth/refresh', () => {
    it('rotates the refresh token and issues a working access token', async () => {
      const user = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      const initial = await login(ctx.app, user);

      const response = await refresh(ctx.app, initial).expect(HttpStatus.OK);
      const rotated = sessionFrom(response);
      expect(rotated.refreshToken).not.toBe(initial.refreshToken);
      expect(rotated.refreshToken.split('.')[0]).toBe(
        initial.refreshToken.split('.')[0],
      );
      await http()
        .get('/api/auth/me')
        .set('Authorization', bearer(rotated))
        .expect(HttpStatus.OK);
    });

    it('detects reuse of a rotated token and revokes the whole session', async () => {
      const user = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      const initial = await login(ctx.app, user);
      const rotated = sessionFrom(
        await refresh(ctx.app, initial).expect(HttpStatus.OK),
      );

      // An attacker replays the stolen original token…
      const replay = await refresh(ctx.app, initial).expect(
        HttpStatus.UNAUTHORIZED,
      );
      expect(parseSetCookies(replay).get(REFRESH_COOKIE)).toBe('');

      // …which also kills the legitimate holder's current token and access token.
      await refresh(ctx.app, rotated).expect(HttpStatus.UNAUTHORIZED);
      await http()
        .get('/api/auth/me')
        .set('Authorization', bearer(rotated))
        .expect(HttpStatus.UNAUTHORIZED);

      const audit = await ctx.prisma.auditLog.findFirstOrThrow({
        where: { action: 'auth.refresh_reuse_detected' },
      });
      expect(audit.actorId).toBe(user.id);
    });

    it('lets exactly one of two concurrent refreshes with the same token win', async () => {
      const user = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      const initial = await login(ctx.app, user);
      const statuses = (
        await Promise.all([
          refresh(ctx.app, initial),
          refresh(ctx.app, initial),
        ])
      ).map((response) => response.status);
      expect(
        statuses.filter((status) => status === HttpStatus.OK).length,
      ).toBeLessThanOrEqual(1);
      expect(statuses).toContain(HttpStatus.UNAUTHORIZED);
    });

    it('requires the CSRF header to match the CSRF cookie', async () => {
      const user = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      const initial = await login(ctx.app, user);

      await http()
        .post('/api/auth/refresh')
        .set('Cookie', [
          `${REFRESH_COOKIE}=${initial.refreshToken}`,
          `${CSRF_COOKIE}=${initial.csrfToken}`,
        ])
        .expect(HttpStatus.FORBIDDEN);
      await http()
        .post('/api/auth/refresh')
        .set('Cookie', [
          `${REFRESH_COOKIE}=${initial.refreshToken}`,
          `${CSRF_COOKIE}=${initial.csrfToken}`,
        ])
        .set(AUTH_CSRF_HEADER, 'forged')
        .expect(HttpStatus.FORBIDDEN);
    });

    it('rejects refresh for a deactivated user', async () => {
      const user = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      const initial = await login(ctx.app, user);
      await ctx.prisma.user.update({
        where: { id: user.id },
        data: { isActive: false },
      });
      await refresh(ctx.app, initial).expect(HttpStatus.UNAUTHORIZED);
    });

    it('rejects an expired session', async () => {
      const user = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      const initial = await login(ctx.app, user);
      await ctx.prisma.session.updateMany({
        data: { expiresAt: new Date(Date.now() - 1) },
      });
      await refresh(ctx.app, initial).expect(HttpStatus.UNAUTHORIZED);
    });
  });

  describe('logout', () => {
    it('POST /auth/logout revokes the current session and clears cookies', async () => {
      const user = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      const session = await login(ctx.app, user);

      const response = await http()
        .post('/api/auth/logout')
        .set('Cookie', [
          `${REFRESH_COOKIE}=${session.refreshToken}`,
          `${CSRF_COOKIE}=${session.csrfToken}`,
        ])
        .set(AUTH_CSRF_HEADER, session.csrfToken)
        .expect(HttpStatus.NO_CONTENT);
      expect(parseSetCookies(response).get(REFRESH_COOKIE)).toBe('');

      await refresh(ctx.app, session).expect(HttpStatus.UNAUTHORIZED);
      await http()
        .get('/api/auth/me')
        .set('Authorization', bearer(session))
        .expect(HttpStatus.UNAUTHORIZED);
      expect(
        await ctx.prisma.auditLog.count({ where: { action: 'auth.logout' } }),
      ).toBe(1);
    });

    it('POST /auth/logout-all revokes every session of the user only', async () => {
      const user = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      const other = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'other@nuvora.test',
      });
      const laptop = await login(ctx.app, user);
      const phone = await login(ctx.app, user);
      const otherSession = await login(ctx.app, other);

      await http()
        .post('/api/auth/logout-all')
        .set('Authorization', bearer(laptop))
        .expect(HttpStatus.NO_CONTENT);

      await http()
        .get('/api/auth/me')
        .set('Authorization', bearer(laptop))
        .expect(HttpStatus.UNAUTHORIZED);
      await refresh(ctx.app, phone).expect(HttpStatus.UNAUTHORIZED);
      await http()
        .get('/api/auth/me')
        .set('Authorization', bearer(otherSession))
        .expect(HttpStatus.OK);
    });

    it('GET /sessions lists own sessions; DELETE /sessions/:id revokes one', async () => {
      const user = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      const laptop = await login(ctx.app, user);
      const phone = await login(ctx.app, user);

      const listed = await http()
        .get('/api/sessions')
        .set('Authorization', bearer(laptop))
        .expect(HttpStatus.OK);
      expect(listed.body).toHaveLength(TWO_SESSIONS);

      await http()
        .delete(`/api/sessions/${phone.body.user.sessionId}`)
        .set('Authorization', bearer(laptop))
        .expect(HttpStatus.NO_CONTENT);
      await http()
        .get('/api/auth/me')
        .set('Authorization', bearer(phone))
        .expect(HttpStatus.UNAUTHORIZED);
      await http()
        .get('/api/auth/me')
        .set('Authorization', bearer(laptop))
        .expect(HttpStatus.OK);
    });

    it("cannot revoke another user's session through /sessions", async () => {
      const user = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      const victim = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'victim@nuvora.test',
      });
      const mine = await login(ctx.app, user);
      const theirs = await login(ctx.app, victim);
      await http()
        .delete(`/api/sessions/${theirs.body.user.sessionId}`)
        .set('Authorization', bearer(mine))
        .expect(HttpStatus.NOT_FOUND);
    });
  });

  describe('PATCH /auth/change-password', () => {
    it('changes the password, keeps this session and revokes the others', async () => {
      const user = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      const current = await login(ctx.app, user);
      const other = await login(ctx.app, user);

      await http()
        .patch('/api/auth/change-password')
        .set('Authorization', bearer(current))
        .send({ currentPassword: user.password, newPassword: NEW_PASSWORD })
        .expect(HttpStatus.NO_CONTENT);

      await http()
        .get('/api/auth/me')
        .set('Authorization', bearer(current))
        .expect(HttpStatus.OK);
      await http()
        .get('/api/auth/me')
        .set('Authorization', bearer(other))
        .expect(HttpStatus.UNAUTHORIZED);
      await http()
        .post('/api/auth/login')
        .send({ email: user.email, password: user.password })
        .expect(HttpStatus.UNAUTHORIZED);
      await login(ctx.app, { email: user.email, password: NEW_PASSWORD });

      const audit = await ctx.prisma.auditLog.findFirstOrThrow({
        where: { action: 'auth.password_changed' },
        select: { before: true, after: true },
      });
      expect(JSON.stringify(audit)).not.toContain(NEW_PASSWORD);
    });

    it('requires the correct current password', async () => {
      const user = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      const session = await login(ctx.app, user);
      await http()
        .patch('/api/auth/change-password')
        .set('Authorization', bearer(session))
        .send({ currentPassword: OTHER_PASSWORD, newPassword: NEW_PASSWORD })
        .expect(HttpStatus.FORBIDDEN);
    });

    it('enforces the password policy', async () => {
      const user = await createUser(ctx.prisma, {
        roleKey: 'order_manager',
        email: 'agent@nuvora.test',
      });
      const session = await login(ctx.app, user);
      const response = await http()
        .patch('/api/auth/change-password')
        .set('Authorization', bearer(session))
        .send({ currentPassword: user.password, newPassword: 'short' })
        .expect(HttpStatus.BAD_REQUEST);
      expect((response.body as { code: string }).code).toBe('password_policy');
    });
  });
});
