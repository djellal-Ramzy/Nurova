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

export type PurgeResult = { sessions: number; authAttempts: number; abandonedAttempts: number };

type Writer = Pick<Prisma.TransactionClient, 'session' | 'authAttempt'>;

/** Same lock name on every instance: only one of them purges per round. */
const PURGE_LOCK = 'nuvora:maintenance:purge';
const PURGE_TIMEOUT_MS = 30_000;
/** First round soon after boot (instances restarted more often than the interval would never purge), spread out by jitter. */
const FIRST_RUN_DELAY_MS = 60_000;
const FIRST_RUN_JITTER_MS = 60_000;

/**
 * Deletes rows that no longer serve any purpose:
 * - sessions revoked or expired more than SESSION_RETENTION_DAYS ago (the
 *   audit log keeps the sign-in history);
 * - sign-in attempts older than AUTH_ATTEMPT_RETENTION_DAYS (at least the
 *   90-day "known client" window, or owners would lose that protection).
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
    return { sessions: sessions.count, authAttempts: authAttempts.count, abandonedAttempts: abandoned.count };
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
      if (result) this.logger.log(`Purged ${result.sessions} sessions and ${result.authAttempts} sign-in attempts; settled ${result.abandonedAttempts} abandoned attempts`);
    } catch (error: unknown) {
      this.logger.error('Maintenance purge failed', error instanceof Error ? error.stack : String(error));
    }
  }
}
