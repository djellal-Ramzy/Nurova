import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AuthSettings } from '../../common/security/auth-settings.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService, type AuditAction } from '../audit/audit.service.js';

export type LoginFailureReason =
  'unknown_email' | 'bad_password' | 'inactive' | 'deleted';

const FAILED_ACTION: AuditAction = 'auth.login_failed';
const SUCCEEDED_ACTION: AuditAction = 'auth.login_succeeded';

/**
 * Per-account brute-force protection, complementing the per-IP rate limit.
 *
 * Failed attempts are audit rows keyed by a hash of the normalised e-mail
 * ("auth_identity"), so unknown and existing e-mails are throttled exactly
 * alike (no enumeration) and no plaintext e-mail of a non-user is stored.
 * A successful login resets the count.
 */
@Injectable()
export class LoginAttemptsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: AuthSettings,
  ) {}

  identityKey(normalizedEmail: string): string {
    return createHash('sha256').update(normalizedEmail).digest('hex');
  }

  /**
   * Two thresholds, so the lock cannot be turned against the account owner:
   * - per (identity, client address): LOGIN_MAX_FAILURES. One attacker
   *   hammering an e-mail blocks only themselves; the owner, from another
   *   address, can still sign in.
   * - per identity, all addresses together: LOGIN_MAX_FAILURES_PER_IDENTITY,
   *   much higher, as a backstop against attacks spread over many addresses.
   */
  async isBlocked(
    identityKey: string,
    userId: string | null,
    ipAddress: string | null,
  ): Promise<boolean> {
    const windowStart = new Date(
      Date.now() - this.settings.loginFailureWindowMs,
    );
    const lastSuccess = userId
      ? await this.prisma.auditLog.findFirst({
          where: {
            entityType: 'user',
            entityId: userId,
            action: SUCCEEDED_ACTION,
          },
          orderBy: { createdAt: 'desc' },
          select: { createdAt: true },
        })
      : null;
    const since =
      lastSuccess && lastSuccess.createdAt > windowStart
        ? lastSuccess.createdAt
        : windowStart;

    const failuresSince = {
      entityType: 'auth_identity',
      entityId: identityKey,
      action: FAILED_ACTION,
      createdAt: { gt: since },
    };
    const [fromThisAddress, fromEverywhere] = await Promise.all([
      this.prisma.auditLog.count({ where: { ...failuresSince, ipAddress } }),
      this.prisma.auditLog.count({ where: failuresSince }),
    ]);
    return (
      fromThisAddress >= this.settings.loginMaxFailures ||
      fromEverywhere >= this.settings.loginMaxFailuresPerIdentity
    );
  }

  async recordFailure(input: {
    identityKey: string;
    userId: string | null;
    reason: LoginFailureReason;
    ipAddress: string | null;
  }): Promise<void> {
    await this.audit.recordSafely({
      actorId: input.userId,
      actorType: 'user',
      action: FAILED_ACTION,
      entityType: 'auth_identity',
      entityId: input.identityKey,
      after: { reason: input.reason, userId: input.userId },
      ipAddress: input.ipAddress,
    });
  }
}
