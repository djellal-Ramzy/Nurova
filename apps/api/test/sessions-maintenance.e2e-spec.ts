import { randomUUID } from 'node:crypto';
import { HttpStatus } from '@nestjs/common';
import request from 'supertest';
import { MaintenanceService } from '../src/modules/maintenance/maintenance.service.js';
import {
  bearer,
  createTestApp,
  createUser,
  DEFAULT_PASSWORD,
  login,
  refresh,
  resetDatabase,
  type TestContext,
} from './support/harness.js';

const MS_PER_DAY = 86_400_000;
const NEW_PASSWORD = 'Granite-Harbor-7781?';
const SESSION_RETENTION_DAYS = 30;
const ATTEMPT_RETENTION_DAYS = 90;
/** The seeded long-revoked and long-expired sessions. */
const PURGED_SESSIONS = 2;
const MS_PER_MINUTE = 60_000;
/** Older than the pending timeout (5 minutes): the request that reserved it is long gone. */
const STALE_PENDING_MINUTES = 10;

const daysAgo = (days: number, now: Date): Date => new Date(now.getTime() - days * MS_PER_DAY);

/** Why and when sessions end, and the purge of dead rows. */
describe('Sessions bookkeeping and maintenance (e2e)', () => {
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

  const reasonOf = async (sessionId: string): Promise<string | null> =>
    (await ctx.prisma.session.findUniqueOrThrow({ where: { id: sessionId } })).revokedReason;

  describe('revocation reasons', () => {
    it('records "logout" when the user signs out', async () => {
      const user = await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'a@nuvora.test' });
      const session = await login(ctx.app, user);
      await http()
        .post('/api/auth/logout')
        .set('Cookie', [`nv_rt=${session.refreshToken}`, `nv_csrf=${session.csrfToken}`])
        .set('x-csrf-token', session.csrfToken)
        .expect(HttpStatus.NO_CONTENT);
      expect(await reasonOf(session.body.user.sessionId)).toBe('logout');
    });

    it('records "reuse_detected" when a rotated refresh token is replayed', async () => {
      const user = await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'a@nuvora.test' });
      const session = await login(ctx.app, user);
      await refresh(ctx.app, session).expect(HttpStatus.OK);
      await refresh(ctx.app, session).expect(HttpStatus.UNAUTHORIZED);
      expect(await reasonOf(session.body.user.sessionId)).toBe('reuse_detected');
    });

    it('records "password_changed" on the other sessions when the password changes', async () => {
      const user = await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'a@nuvora.test' });
      const other = await login(ctx.app, user);
      const current = await login(ctx.app, user);
      await http()
        .patch('/api/auth/change-password')
        .set('Authorization', bearer(current))
        .send({ currentPassword: DEFAULT_PASSWORD, newPassword: NEW_PASSWORD })
        .expect(HttpStatus.NO_CONTENT);
      expect(await reasonOf(other.body.user.sessionId)).toBe('password_changed');
      expect(await reasonOf(current.body.user.sessionId)).toBeNull();
    });

    it('records "deactivated" when an administrator deactivates the user', async () => {
      const admin = await createUser(ctx.prisma, { roleKey: 'administrator', email: 'admin@nuvora.test' });
      const agent = await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'a@nuvora.test' });
      const agentSession = await login(ctx.app, agent);
      const adminSession = await login(ctx.app, admin);
      await http()
        .patch(`/api/users/${agent.id}/status`)
        .set('Authorization', bearer(adminSession))
        .send({ isActive: false })
        .expect(HttpStatus.OK);
      expect(await reasonOf(agentSession.body.user.sessionId)).toBe('deactivated');
    });
  });

  it('stamps last use on refresh', async () => {
    const user = await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'a@nuvora.test' });
    const session = await login(ctx.app, user);
    await refresh(ctx.app, session).expect(HttpStatus.OK);
    const row = await ctx.prisma.session.findUniqueOrThrow({ where: { id: session.body.user.sessionId } });
    expect(row.lastUsedAt).toBeInstanceOf(Date);
  });

  describe('purge', () => {
    it('deletes only sessions that ended long ago and old sign-in attempts', async () => {
      const now = new Date();
      const user = await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'a@nuvora.test' });
      const session = (overrides: { expiresAt: Date; revokedAt?: Date }) =>
        ctx.prisma.session.create({
          data: { userId: user.id, refreshTokenHash: randomUUID(), ...overrides },
          select: { id: true },
        });
      const live = await session({ expiresAt: daysAgo(-1, now) });
      const recentlyRevoked = await session({ expiresAt: daysAgo(-1, now), revokedAt: daysAgo(1, now) });
      const longRevoked = await session({
        expiresAt: daysAgo(-1, now),
        revokedAt: daysAgo(SESSION_RETENTION_DAYS + 1, now),
      });
      const longExpired = await session({ expiresAt: daysAgo(SESSION_RETENTION_DAYS + 1, now) });
      const attempt = (createdAt: Date) =>
        ctx.prisma.authAttempt.create({
          data: { identityKey: 'k', clientKey: 'c', outcome: 'failure', createdAt },
          select: { id: true },
        });
      const recentAttempt = await attempt(daysAgo(1, now));
      const oldAttempt = await attempt(daysAgo(ATTEMPT_RETENTION_DAYS + 1, now));

      const result = await ctx.app.get(MaintenanceService).purge(now);

      expect(result).toEqual({ sessions: PURGED_SESSIONS, authAttempts: 1, abandonedAttempts: 0 });
      const remainingSessions = (await ctx.prisma.session.findMany({ select: { id: true } })).map(({ id }) => id);
      expect(remainingSessions.sort()).toEqual([live.id, recentlyRevoked.id].sort());
      expect(remainingSessions).not.toContain(longRevoked.id);
      expect(remainingSessions).not.toContain(longExpired.id);
      const remainingAttempts = (await ctx.prisma.authAttempt.findMany({ select: { id: true } })).map(({ id }) => id);
      expect(remainingAttempts).toEqual([recentAttempt.id]);
      expect(remainingAttempts).not.toContain(oldAttempt.id);
    });

    it('settles attempts left pending by a crashed request as errors, so they stop counting', async () => {
      const now = new Date();
      const pending = (createdAt: Date) =>
        ctx.prisma.authAttempt.create({
          data: { identityKey: 'k', clientKey: 'c', outcome: 'pending', createdAt },
          select: { id: true },
        });
      const stale = await pending(new Date(now.getTime() - STALE_PENDING_MINUTES * MS_PER_MINUTE));
      const inFlight = await pending(now);

      const result = await ctx.app.get(MaintenanceService).purge(now);

      expect(result.abandonedAttempts).toBe(1);
      const outcomeOf = async (id: string) =>
        (await ctx.prisma.authAttempt.findUniqueOrThrow({ where: { id } })).outcome;
      expect(await outcomeOf(stale.id)).toBe('error');
      expect(await outcomeOf(inFlight.id)).toBe('pending');
    });
  });
});
