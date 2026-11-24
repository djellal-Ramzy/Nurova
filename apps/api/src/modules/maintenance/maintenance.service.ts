import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MS_PER_DAY, MS_PER_MINUTE } from '../../common/security/auth-settings.js';
import type { ValidatedEnvironment } from '../../config/env.config.js';
import { PrismaService } from '../../database/prisma.service.js';

export type PurgeResult = { sessions: number; authAttempts: number };

/** Same lock name on every instance: only one of them purges per round. */
const PURGE_LOCK = 'nuvora:maintenance:purge';
const PURGE_TIMEOUT_MS = 30_000;

/**
 * Deletes rows that no longer serve any purpose:
 * - sessions revoked or expired more than SESSION_RETENTION_DAYS ago (the
 *   audit log keeps the sign-in history);
 * - sign-in attempts older than AUTH_ATTEMPT_RETENTION_DAYS (at least the
 *   90-day "known client" window, or owners would lose that protection).
 * Runs every MAINTENANCE_INTERVAL_MINUTES (0 disables the schedule).
 */
@Injectable()
export class MaintenanceService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(MaintenanceService.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<ValidatedEnvironment, true>,
  ) {}

  onApplicationBootstrap(): void {
    const minutes = this.config.get('MAINTENANCE_INTERVAL_MINUTES', { infer: true });
    if (!minutes) return;
    this.timer = setInterval(() => void this.runScheduled(), minutes * MS_PER_MINUTE);
    // Never keeps the process alive on its own.
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  async purge(now: Date): Promise<PurgeResult> {
    const sessionCutoff = new Date(
      now.getTime() - this.config.get('SESSION_RETENTION_DAYS', { infer: true }) * MS_PER_DAY,
    );
    const attemptCutoff = new Date(
      now.getTime() - this.config.get('AUTH_ATTEMPT_RETENTION_DAYS', { infer: true }) * MS_PER_DAY,
    );
    const [sessions, authAttempts] = await this.prisma.$transaction(
      [
        this.prisma.session.deleteMany({
          where: { OR: [{ revokedAt: { lt: sessionCutoff } }, { expiresAt: { lt: sessionCutoff } }] },
        }),
        this.prisma.authAttempt.deleteMany({ where: { createdAt: { lt: attemptCutoff } } }),
      ],
    );
    return { sessions: sessions.count, authAttempts: authAttempts.count };
  }

  /** One instance at a time; a failure is logged and retried next round. */
  private async runScheduled(): Promise<void> {
    try {
      const result = await this.prisma.$transaction(
        async (tx) => {
          const [lock] = await tx.$queryRaw<Array<{ acquired: boolean }>>`
            SELECT pg_try_advisory_xact_lock(hashtext(${PURGE_LOCK})) AS acquired`;
          return lock?.acquired ? this.purge(new Date()) : null;
        },
        { timeout: PURGE_TIMEOUT_MS },
      );
      if (result) this.logger.log(`Purged ${result.sessions} sessions and ${result.authAttempts} sign-in attempts`);
    } catch (error: unknown) {
      this.logger.error('Maintenance purge failed', error instanceof Error ? error.stack : String(error));
    }
  }
}
