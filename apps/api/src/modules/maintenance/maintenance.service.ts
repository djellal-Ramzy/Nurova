import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MS_PER_DAY, MS_PER_MINUTE } from '../../common/security/auth-settings.js';
import type { ValidatedEnvironment } from '../../config/env.config.js';
import type { Prisma } from '@nuvora/database';
import { PrismaService } from '../../database/prisma.service.js';
import { ABANDONED_ATTEMPT_MS } from '../auth/login-attempts.service.js';
import { MediaCleanupService } from '../media/media-cleanup.service.js';
import { SettingsService } from '../settings/settings.service.js';

export type PurgeResult = {
  sessions: number;
  authAttempts: number;
  abandonedAttempts: number;
  unverifiedAccounts: number;
  customerSessions: number;
  accountTokens: number;
  sentEmails: number;
  doneOutboxMessages: number;
  ipHashesCleared: number;
  userAgentsCleared: number;
  lookupAttempts: number;
  /** Checkout idempotency locks and records past their expiry (they are never replayed again). */
  idempotencyKeys: number;
  /** Carrier webhooks refused as unverified, past their retention (accepted ones stay: tracking history). */
  refusedWebhooks: number;
};

type Writer = Pick<
  Prisma.TransactionClient,
  'session' | 'authAttempt' | 'customerAccount' | 'customerSession' | 'accountToken' | 'notificationMessage' | 'outboxMessage' | 'order' | 'orderLookupAttempt' | 'idempotencyKey' | 'webhookEvent'
>;

/** Same lock name on every instance: only one of them purges per round. */
const PURGE_LOCK = 'nuvora:maintenance:purge';
const PURGE_TIMEOUT_MS = 30_000;
/** First round soon after boot (instances restarted more often than the interval would never purge), spread out by jitter. */
const FIRST_RUN_DELAY_MS = 60_000;
const FIRST_RUN_JITTER_MS = 60_000;
/** An address nobody confirmed within a week is released. */
const UNVERIFIED_ACCOUNT_DAYS = 7;
/** Used or expired links are kept a day, for support questions. */
const SPENT_TOKEN_DAYS = 1;
/** Delivery history of sent or abandoned e-mail. */
const SENT_EMAIL_DAYS = 30;
/** Finished background tasks; pending and dead ones stay until handled. */
const DONE_OUTBOX_DAYS = 14;
/** Order tracking lookups only feed the brute-force limits (one hour windows). */
const LOOKUP_ATTEMPT_DAYS = 7;
/** Refused carrier webhooks (bad signature or token) are kept this long for investigation; anyone can send them. */
const REFUSED_WEBHOOK_DAYS = 30;

/**
 * Deletes rows that no longer serve any purpose:
 * - sessions revoked or expired more than SESSION_RETENTION_DAYS ago (the
 *   audit log keeps the sign-in history);
 * - sign-in attempts older than AUTH_ATTEMPT_RETENTION_DAYS (at least the
 *   90-day "known client" window, or owners would lose that protection).
 * - outbox messages done more than DONE_OUTBOX_DAYS ago; order IP hashes and
 *   user agents past their retention (Admin Settings, privacy); tracking
 *   lookup attempts older than LOOKUP_ATTEMPT_DAYS;
 * - customer accounts never verified within UNVERIFIED_ACCOUNT_DAYS (their
 *   address becomes free again), ended customer sessions, account tokens
 *   used or expired more than a day ago, sent or dead e-mail rows older than
 *   SENT_EMAIL_DAYS.
 * And settles attempts left "pending" by a crashed request as "error", so
 * they stop counting towards a lockout.
 * Runs every MAINTENANCE_INTERVAL_MINUTES (0 disables the schedule).
 */
@Injectable()
export class MaintenanceService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(MaintenanceService.name);
  private timer: NodeJS.Timeout | undefined;
  private firstRun: NodeJS.Timeout | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<ValidatedEnvironment, true>,
    private readonly mediaCleanup: MediaCleanupService,
    private readonly settings: SettingsService,
  ) {}

  onApplicationBootstrap(): void {
    const minutes = this.config.get('MAINTENANCE_INTERVAL_MINUTES', { infer: true });
    if (!minutes) return;
    this.firstRun = setTimeout(
      () => void this.runScheduled(),
      FIRST_RUN_DELAY_MS + Math.random() * FIRST_RUN_JITTER_MS,
    );
    this.timer = setInterval(() => void this.runScheduled(), minutes * MS_PER_MINUTE);
    // Neither keeps the process alive on its own.
    this.firstRun.unref();
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearTimeout(this.firstRun);
    clearInterval(this.timer);
  }

  async purge(now: Date): Promise<PurgeResult> {
    return this.prisma.$transaction((tx) => this.purgeWith(tx, now), { timeout: PURGE_TIMEOUT_MS });
  }

  /** Runs on the given transaction, so the scheduled round purges on the connection holding the lock. */
  private async purgeWith(writer: Writer, now: Date): Promise<PurgeResult> {
    const sessionCutoff = new Date(
      now.getTime() - this.config.get('SESSION_RETENTION_DAYS', { infer: true }) * MS_PER_DAY,
    );
    const attemptCutoff = new Date(
      now.getTime() - this.config.get('AUTH_ATTEMPT_RETENTION_DAYS', { infer: true }) * MS_PER_DAY,
    );
    const sessions = await writer.session.deleteMany({
      where: { OR: [{ revokedAt: { lt: sessionCutoff } }, { expiresAt: { lt: sessionCutoff } }] },
    });
    const authAttempts = await writer.authAttempt.deleteMany({ where: { createdAt: { lt: attemptCutoff } } });
    const abandoned = await writer.authAttempt.updateMany({
      where: { outcome: 'pending', createdAt: { lt: new Date(now.getTime() - ABANDONED_ATTEMPT_MS) } },
      data: { outcome: 'error' },
    });
    const customers = await this.purgeCustomers(writer, now, sessionCutoff);
    const outbox = await writer.outboxMessage.deleteMany({
      where: { status: 'done', processedAt: { lt: new Date(now.getTime() - DONE_OUTBOX_DAYS * MS_PER_DAY) } },
    });
    const privacy = await this.purgeOrderClientData(writer, now);
    const idempotency = await writer.idempotencyKey.deleteMany({ where: { expiresAt: { lt: now } } });
    const refusedWebhooks = await writer.webhookEvent.deleteMany({ where: { signatureOk: false, status: 'ignored', receivedAt: { lt: new Date(now.getTime() - REFUSED_WEBHOOK_DAYS * MS_PER_DAY) } } });
    return { sessions: sessions.count, authAttempts: authAttempts.count, abandonedAttempts: abandoned.count, ...customers, doneOutboxMessages: outbox.count, ...privacy, idempotencyKeys: idempotency.count, refusedWebhooks: refusedWebhooks.count };
  }

  /** Client data kept on orders for fraud checks expires as configured in Admin Settings (privacy). */
  private async purgeOrderClientData(writer: Writer, now: Date): Promise<Pick<PurgeResult, 'ipHashesCleared' | 'userAgentsCleared' | 'lookupAttempts'>> {
    const privacy = await this.settings.get('privacy');
    const daysBefore = (days: number) => new Date(now.getTime() - days * MS_PER_DAY);
    const ipCutoff = daysBefore(privacy.ipHashRetentionDays);
    // ip_address is no longer written; any legacy value goes with the hash.
    const ipHashes = await writer.order.updateMany({
      where: { createdAt: { lt: ipCutoff }, OR: [{ ipHash: { not: null } }, { ipAddress: { not: null } }] },
      data: { ipHash: null, ipAddress: null },
    });
    const userAgents = await writer.order.updateMany({
      where: { createdAt: { lt: daysBefore(privacy.userAgentRetentionDays) }, userAgent: { not: null } },
      data: { userAgent: null },
    });
    const lookups = await writer.orderLookupAttempt.deleteMany({ where: { createdAt: { lt: daysBefore(LOOKUP_ATTEMPT_DAYS) } } });
    return { ipHashesCleared: ipHashes.count, userAgentsCleared: userAgents.count, lookupAttempts: lookups.count };
  }

  private async purgeCustomers(
    writer: Writer,
    now: Date,
    sessionCutoff: Date,
  ): Promise<Pick<PurgeResult, 'unverifiedAccounts' | 'customerSessions' | 'accountTokens' | 'sentEmails'>> {
    const daysBefore = (days: number) => new Date(now.getTime() - days * MS_PER_DAY);
    // Unverified accounts hold no consent rows (written on verification), so they delete cleanly.
    const unverified = await writer.customerAccount.deleteMany({
      where: { emailVerifiedAt: null, deletedAt: null, createdAt: { lt: daysBefore(UNVERIFIED_ACCOUNT_DAYS) } },
    });
    const customerSessions = await writer.customerSession.deleteMany({
      where: { OR: [{ revokedAt: { lt: sessionCutoff } }, { expiresAt: { lt: sessionCutoff } }] },
    });
    const spentBefore = daysBefore(SPENT_TOKEN_DAYS);
    const tokens = await writer.accountToken.deleteMany({
      where: { OR: [{ usedAt: { lt: spentBefore } }, { expiresAt: { lt: spentBefore } }] },
    });
    const emails = await writer.notificationMessage.deleteMany({
      where: { channel: 'email', status: { in: ['sent', 'dead'] }, createdAt: { lt: daysBefore(SENT_EMAIL_DAYS) } },
    });
    return {
      unverifiedAccounts: unverified.count,
      customerSessions: customerSessions.count,
      accountTokens: tokens.count,
      sentEmails: emails.count,
    };
  }

  /** One instance at a time; a failure is logged and retried next round. */
  private async runScheduled(): Promise<void> {
    try {
      const result = await this.prisma.$transaction(
        async (tx) => {
          const [lock] = await tx.$queryRaw<Array<{ acquired: boolean }>>`
            SELECT pg_try_advisory_xact_lock(hashtext(${PURGE_LOCK})) AS acquired`;
          return lock?.acquired ? this.purgeWith(tx, new Date()) : null;
        },
        { timeout: PURGE_TIMEOUT_MS },
      );
      if (!result) return;
      this.logger.log(`Purged ${result.sessions} sessions and ${result.authAttempts} sign-in attempts; settled ${result.abandonedAttempts} abandoned attempts`);
    } catch (error: unknown) {
      this.logger.error('Maintenance purge failed', error instanceof Error ? error.stack : String(error));
      return;
    }
    await this.purgeMedia();
  }

  /** Outside the database transaction: it calls the storage provider. Only the round holding the lock runs it. */
  private async purgeMedia(): Promise<void> {
    try {
      const removed = await this.mediaCleanup.purgeOrphans(new Date());
      if (removed > 0) this.logger.log(`Removed ${removed} abandoned media uploads`);
    } catch (error: unknown) {
      this.logger.error('Media clean-up failed', error instanceof Error ? error.stack : String(error));
    }
  }
}
