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

      expect(result).toMatchObject({ sessions: PURGED_SESSIONS, authAttempts: 1, abandonedAttempts: 0 });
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

  describe('customer housekeeping', () => {
    const UNVERIFIED_DAYS = 7;
    const SENT_EMAIL_DAYS = 30;
    const purge = (now: Date) => ctx.app.get(MaintenanceService).purge(now);
    const account = (email: string, createdAt: Date, verified: boolean) =>
      ctx.prisma.customerAccount.create({
        data: { email, fullName: 'Test', createdAt, emailVerifiedAt: verified ? createdAt : null },
        select: { id: true },
      });

    it('deletes unverified accounts older than 7 days, and only those', async () => {
      const now = new Date();
      const stale = await account('stale@example.test', daysAgo(UNVERIFIED_DAYS + 1, now), false);
      const fresh = await account('fresh@example.test', daysAgo(1, now), false);
      const verified = await account('old@example.test', daysAgo(UNVERIFIED_DAYS + 1, now), true);

      const result = await purge(now);
      expect(result.unverifiedAccounts).toBe(1);
      const remaining = (await ctx.prisma.customerAccount.findMany({ select: { id: true } })).map(({ id }) => id).sort();
      expect(remaining).toEqual([fresh.id, verified.id].sort());
      expect(remaining).not.toContain(stale.id);
    });

    it('purges ended customer sessions like staff sessions', async () => {
      const now = new Date();
      const { id } = await account('buyer@example.test', now, true);
      const session = (revokedAt: Date | null) =>
        ctx.prisma.customerSession.create({
          data: { customerAccountId: id, refreshTokenHash: randomUUID(), expiresAt: daysAgo(-1, now), revokedAt },
        });
      await session(daysAgo(SESSION_RETENTION_DAYS + 1, now));
      const live = await session(null);

      expect((await purge(now)).customerSessions).toBe(1);
      expect((await ctx.prisma.customerSession.findMany({ select: { id: true } })).map((row) => row.id)).toEqual([live.id]);
    });

    it('deletes used or expired account tokens after a day', async () => {
      const now = new Date();
      const { id } = await account('buyer@example.test', now, true);
      const token = (data: { usedAt?: Date; expiresAt: Date }) =>
        ctx.prisma.accountToken.create({
          data: { customerAccountId: id, purpose: 'reset_password', tokenHash: randomUUID(), ...data },
          select: { id: true },
        });
      await token({ usedAt: daysAgo(2, now), expiresAt: daysAgo(-1, now) });
      await token({ expiresAt: daysAgo(2, now) });
      const pending = await token({ expiresAt: daysAgo(-1, now) });

      expect((await purge(now)).accountTokens).toBe(2);
      expect((await ctx.prisma.accountToken.findMany({ select: { id: true } })).map((row) => row.id)).toEqual([pending.id]);
    });

    it('deletes sent and dead e-mail rows after 30 days', async () => {
      const now = new Date();
      const mail = (status: string, createdAt: Date) =>
        ctx.prisma.notificationMessage.create({
          data: { eventKey: 'email.welcome', channel: 'email', recipient: 'x@example.test', locale: 'ar', renderedBody: '', status, createdAt },
          select: { id: true },
        });
      await mail('sent', daysAgo(SENT_EMAIL_DAYS + 1, now));
      await mail('dead', daysAgo(SENT_EMAIL_DAYS + 1, now));
      const queued = await mail('queued', daysAgo(SENT_EMAIL_DAYS + 1, now));
      const recent = await mail('sent', daysAgo(1, now));

      expect((await purge(now)).sentEmails).toBe(2);
      const remaining = (await ctx.prisma.notificationMessage.findMany({ where: { channel: 'email' }, select: { id: true } })).map((row) => row.id);
      expect(remaining.sort()).toEqual([queued.id, recent.id].sort());
    });

    it('deletes done outbox messages after 14 days, keeps pending and dead ones', async () => {
      const DONE_OUTBOX_DAYS = 14;
      const now = new Date();
      const message = (status: string, createdAt: Date) =>
        ctx.prisma.outboxMessage.create({
          data: { topic: 'test.topic', aggregateType: 'test', aggregateId: randomUUID(), payload: {}, status, createdAt, processedAt: status === 'done' ? createdAt : null },
          select: { id: true },
        });
      await message('done', daysAgo(DONE_OUTBOX_DAYS + 1, now));
      const pending = await message('pending', daysAgo(DONE_OUTBOX_DAYS + 1, now));
      const dead = await message('dead', daysAgo(DONE_OUTBOX_DAYS + 1, now));
      const recent = await message('done', daysAgo(1, now));

      expect((await purge(now)).doneOutboxMessages).toBe(1);
      const remaining = (await ctx.prisma.outboxMessage.findMany({ select: { id: true } })).map((row) => row.id);
      const ids = (list: bigint[]) => list.map(String).toSorted((a, b) => a.localeCompare(b));
      expect(ids(remaining)).toEqual(ids([pending.id, dead.id, recent.id]));
    });

    it('deletes refused carrier webhooks after 30 days, keeps accepted ones and recent refusals', async () => {
      const REFUSED_WEBHOOK_DAYS = 30;
      const now = new Date();
      await ctx.prisma.webhookEvent.deleteMany();
      const webhook = (signatureOk: boolean, status: string, receivedAt: Date) =>
        ctx.prisma.webhookEvent.create({ data: { source: 'test-carrier', signatureOk, status, payload: {}, receivedAt, externalId: signatureOk ? randomUUID() : null }, select: { id: true } });
      await webhook(false, 'ignored', daysAgo(REFUSED_WEBHOOK_DAYS + 1, now));
      const accepted = await webhook(true, 'processed', daysAgo(REFUSED_WEBHOOK_DAYS + 1, now));
      const recentRefusal = await webhook(false, 'ignored', daysAgo(1, now));

      expect((await purge(now)).refusedWebhooks).toBe(1);
      const remaining = (await ctx.prisma.webhookEvent.findMany({ select: { id: true } })).map((row) => String(row.id)).toSorted((a, b) => a.localeCompare(b));
      expect(remaining).toEqual([String(accepted.id), String(recentRefusal.id)].toSorted((a, b) => a.localeCompare(b)));
      await ctx.prisma.webhookEvent.deleteMany();
    });
  });
});
