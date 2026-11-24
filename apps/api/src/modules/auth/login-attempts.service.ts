import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { normalizeIp } from '@nestjs/throttler';
import type { Prisma } from '@nuvora/database';
import { AuthSettings, MS_PER_DAY } from '../../common/security/auth-settings.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService, type AuditAction } from '../audit/audit.service.js';

export type LoginFailureReason =
  'unknown_email' | 'bad_password' | 'inactive' | 'deleted';

const FAILED_ACTION: AuditAction = 'auth.login_failed';
const SUCCEEDED_ACTION: AuditAction = 'auth.login_succeeded';

/** An address the user signed in from within this period counts as "known". */
const KNOWN_ADDRESS_DAYS = 90;
/** Key used when the request carries no client address at all. */
const UNKNOWN_CLIENT = 'unknown';

/** JSON path of the client key inside audit rows' `after` payload. */
const CLIENT_KEY_PATH = ['clientKey'];

export type LoginClient = { clientKey: string };

/**
 * The unit a lockout is counted against: the client IP, with IPv6 grouped by
 * /64 exactly like the rate limiter (an attacker on one IPv6 /64 controls
 * billions of addresses, so a single address means nothing there).
 */
export const clientKeyOf = (ipAddress: string | null): string =>
  ipAddress ? normalizeIp(ipAddress) : UNKNOWN_CLIENT;

const withClientKey = (clientKey: string): Prisma.JsonFilter<'AuditLog'> => ({
  path: CLIENT_KEY_PATH,
  equals: clientKey,
});

/**
 * Per-account brute-force protection, complementing the per-IP rate limit.
 *
 * Failed attempts are audit rows keyed by a hash of the normalised e-mail
 * ("auth_identity"), so unknown and existing e-mails are throttled exactly
 * alike (no enumeration) and no plaintext e-mail of a non-user is stored.
 * Each row carries the client key (`after.clientKey`).
 *
 * Two limits, built so the lock cannot be turned against the account owner:
 * - per (identity, client): LOGIN_MAX_FAILURES. An attacker hammering an
 *   e-mail blocks only their own client. The count restarts only after a
 *   successful sign-in *from that same client*.
 * - per identity, all clients: LOGIN_MAX_FAILURES_PER_IDENTITY, a backstop
 *   against attacks spread over many addresses. It does not apply to clients
 *   the user already signed in from (last KNOWN_ADDRESS_DAYS days), so the
 *   owner keeps access from their usual places during such an attack.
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

  async isBlocked(
    identityKey: string,
    userId: string | null,
    client: LoginClient,
  ): Promise<boolean> {
    const windowStart = new Date(
      Date.now() - this.settings.loginFailureWindowMs,
    );
    const [lastSuccessFromClient, lastSuccessAnywhere, isKnownClient] =
      await Promise.all([
        this.lastSuccess(userId, client.clientKey),
        this.lastSuccess(userId, null),
        this.hasSignedInFrom(userId, client.clientKey),
      ]);

    const failuresSince = (since: Date) => ({
      entityType: 'auth_identity',
      entityId: identityKey,
      action: FAILED_ACTION,
      createdAt: { gt: since },
    });
    const fromThisClient = await this.prisma.auditLog.count({
      where: {
        ...failuresSince(latest(windowStart, lastSuccessFromClient)),
        after: withClientKey(client.clientKey),
      },
    });
    if (fromThisClient >= this.settings.loginMaxFailures) return true;
    if (isKnownClient) return false;

    const fromEverywhere = await this.prisma.auditLog.count({
      where: failuresSince(latest(windowStart, lastSuccessAnywhere)),
    });
    return fromEverywhere >= this.settings.loginMaxFailuresPerIdentity;
  }

  async recordFailure(input: {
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
      after: {
        reason: input.reason,
        userId: input.userId,
        clientKey: input.client.clientKey,
      },
      ipAddress: input.ipAddress,
    });
  }

  /** Most recent successful sign-in of the user, optionally from one client only. */
  private async lastSuccess(
    userId: string | null,
    clientKey: string | null,
  ): Promise<Date | null> {
    if (!userId) return null;
    const row = await this.prisma.auditLog.findFirst({
      where: {
        entityType: 'user',
        entityId: userId,
        action: SUCCEEDED_ACTION,
        ...(clientKey ? { after: withClientKey(clientKey) } : {}),
      },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    return row?.createdAt ?? null;
  }

  private async hasSignedInFrom(
    userId: string | null,
    clientKey: string,
  ): Promise<boolean> {
    if (!userId || clientKey === UNKNOWN_CLIENT) return false;
    const since = new Date(Date.now() - KNOWN_ADDRESS_DAYS * MS_PER_DAY);
    const row = await this.prisma.auditLog.findFirst({
      where: {
        entityType: 'user',
        entityId: userId,
        action: SUCCEEDED_ACTION,
        createdAt: { gt: since },
        after: withClientKey(clientKey),
      },
      select: { id: true },
    });
    return Boolean(row);
  }
}

const latest = (base: Date, candidate: Date | null): Date =>
  candidate && candidate > base ? candidate : base;
