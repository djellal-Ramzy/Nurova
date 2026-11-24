import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { normalizeIp } from '@nestjs/throttler';
import { AuthSettings, MS_PER_DAY } from '../../common/security/auth-settings.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService, type AuditAction } from '../audit/audit.service.js';

export type LoginFailureReason =
  | 'unknown_email'
  | 'bad_password'
  | 'inactive'
  | 'deleted'
  | 'mfa_required';

/** Values of auth_attempts.outcome (CHECK constraint in migration 0004). */
type AttemptOutcome = 'pending' | 'failure' | 'success' | 'blocked';

/** Outcomes that count towards a lockout: failures, and attempts still being evaluated. */
const COUNTED_OUTCOMES: readonly AttemptOutcome[] = ['pending', 'failure'];

const FAILED_ACTION: AuditAction = 'auth.login_failed';

/** A client the user signed in from within this period counts as "known". */
const KNOWN_CLIENT_DAYS = 90;
/** Key used when the request carries no client address at all. */
const UNKNOWN_CLIENT = 'unknown';

export type LoginClient = { clientKey: string };

export type ReservedAttempt = { attemptId: string; blocked: boolean };

/**
 * The unit a lockout is counted against: the client IP, with IPv6 grouped by
 * /64 exactly like the rate limiter (an attacker on one IPv6 /64 controls
 * billions of addresses, so a single address means nothing there).
 */
export const clientKeyOf = (ipAddress: string | null): string =>
  ipAddress ? normalizeIp(ipAddress) : UNKNOWN_CLIENT;

const latest = (base: Date, candidate: Date | null): Date =>
  candidate && candidate > base ? candidate : base;

/**
 * Brute-force protection for back-office sign-in, kept in auth_attempts (not
 * in the audit log, which only receives the events).
 *
 * Reserve-then-count: every attempt first inserts a "pending" row, then
 * counts pending + failed rows *including its own*. Concurrent attempts
 * therefore see each other; under a burst they err on the side of refusing.
 *
 * Two limits, built so the lock cannot be turned against the account owner:
 * - per (identity, client): LOGIN_MAX_FAILURES. An attacker hammering an
 *   e-mail blocks only their own client. The count restarts only after a
 *   successful sign-in *from that same client*.
 * - per identity, all clients: LOGIN_MAX_FAILURES_PER_IDENTITY, a backstop
 *   against attacks spread over many addresses. It does not apply to clients
 *   the user already signed in from (last KNOWN_CLIENT_DAYS days).
 *
 * identity_key is a SHA-256 of the normalised e-mail: unknown and existing
 * e-mails behave alike and no e-mail of a non-user is stored.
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

  async reserve(input: {
    identityKey: string;
    client: LoginClient;
    userId: string | null;
    ipAddress: string | null;
  }): Promise<ReservedAttempt> {
    const { id: attemptId } = await this.prisma.authAttempt.create({
      data: {
        identityKey: input.identityKey,
        clientKey: input.client.clientKey,
        userId: input.userId,
        ipAddress: input.ipAddress,
      },
      select: { id: true },
    });
    return {
      attemptId,
      blocked: await this.isOverLimit(input.identityKey, input.userId, input.client),
    };
  }

  async settle(
    attemptId: string,
    outcome: Exclude<AttemptOutcome, 'pending'>,
    reason?: LoginFailureReason,
  ): Promise<void> {
    await this.prisma.authAttempt.update({
      where: { id: attemptId },
      data: { outcome, reason: reason ?? null },
    });
  }

  /** The security event, in the audit log (the attempt itself lives in auth_attempts). */
  async auditFailure(input: {
    identityKey: string;
    userId: string | null;
    reason: LoginFailureReason;
    client: LoginClient;
    ipAddress: string | null;
  }): Promise<void> {
    await this.audit.recordSafely({
      actorId: input.userId,
      actorType: 'user',
      action: FAILED_ACTION,
      entityType: 'auth_identity',
      entityId: input.identityKey,
      after: { reason: input.reason, userId: input.userId, clientKey: input.client.clientKey },
      ipAddress: input.ipAddress,
    });
  }

  private async isOverLimit(
    identityKey: string,
    userId: string | null,
    client: LoginClient,
  ): Promise<boolean> {
    const windowStart = new Date(Date.now() - this.settings.loginFailureWindowMs);
    const [lastSuccessFromClient, lastSuccessAnywhere, isKnownClient] = await Promise.all([
      this.lastSuccess(identityKey, client.clientKey),
      this.lastSuccess(identityKey, null),
      this.hasSignedInFrom(userId, client.clientKey),
    ]);

    const counted = (since: Date) => ({
      identityKey,
      outcome: { in: [...COUNTED_OUTCOMES] },
      createdAt: { gt: since },
    });
    // ">": the attempt being evaluated is one of the counted rows.
    const fromThisClient = await this.prisma.authAttempt.count({
      where: { ...counted(latest(windowStart, lastSuccessFromClient)), clientKey: client.clientKey },
    });
    if (fromThisClient > this.settings.loginMaxFailures) return true;
    if (isKnownClient) return false;

    const fromEverywhere = await this.prisma.authAttempt.count({
      where: counted(latest(windowStart, lastSuccessAnywhere)),
    });
    return fromEverywhere > this.settings.loginMaxFailuresPerIdentity;
  }

  /** Most recent successful sign-in for this identity, optionally from one client only. */
  private async lastSuccess(identityKey: string, clientKey: string | null): Promise<Date | null> {
    const row = await this.prisma.authAttempt.findFirst({
      where: { identityKey, outcome: 'success', ...(clientKey ? { clientKey } : {}) },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    return row?.createdAt ?? null;
  }

  private async hasSignedInFrom(userId: string | null, clientKey: string): Promise<boolean> {
    if (!userId || clientKey === UNKNOWN_CLIENT) return false;
    const row = await this.prisma.authAttempt.findFirst({
      where: {
        userId,
        clientKey,
        outcome: 'success',
        createdAt: { gt: new Date(Date.now() - KNOWN_CLIENT_DAYS * MS_PER_DAY) },
      },
      select: { id: true },
    });
    return Boolean(row);
  }
}
