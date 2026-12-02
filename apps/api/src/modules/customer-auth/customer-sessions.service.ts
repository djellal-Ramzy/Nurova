import { Injectable, NotFoundException } from '@nestjs/common';
import type { SessionResponse } from '@nuvora/contracts';
import type { Prisma } from '@nuvora/database';
import { AuthSettings } from '../../common/security/auth-settings.js';
import { RefreshTokenCodec, type ParsedRefreshToken } from '../../common/security/refresh-token.codec.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { IssuedSession, RevocationReason } from '../sessions/sessions.service.js';

type Writer = Pick<Prisma.TransactionClient, 'customerSession'>;

export type CustomerRotationResult =
  | ({ status: 'rotated'; accountId: string } & IssuedSession)
  | { status: 'invalid' }
  | { status: 'reuse_detected'; accountId: string; sessionId: string };

type AccountState = { isActive: boolean; deletedAt: Date | null; emailVerifiedAt: Date | null };

const unusableReason = (account: AccountState): RevocationReason => {
  if (account.deletedAt) return 'deleted';
  if (!account.isActive) return 'deactivated';
  return 'expired';
};

const isUsable = (account: AccountState): boolean =>
  account.isActive && account.deletedAt === null && account.emailVerifiedAt !== null;

/**
 * Customer sessions, same rules as staff sessions (SessionsService) on their
 * own table: the row holds only the HMAC of the current refresh secret, each
 * refresh rotates it, a superseded secret revokes the whole session.
 */
@Injectable()
export class CustomerSessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly codec: RefreshTokenCodec,
    private readonly settings: AuthSettings,
  ) {}

  async create(
    input: { accountId: string; userAgent: string | null; ipAddress: string | null },
    writer: Writer = this.prisma,
  ): Promise<IssuedSession> {
    const secret = this.codec.generateSecret();
    const now = Date.now();
    const expiresAt = new Date(
      Math.min(now + this.settings.customerRefreshIdleTtlMs, now + this.settings.customerRefreshAbsoluteTtlMs),
    );
    const session = await writer.customerSession.create({
      data: {
        customerAccountId: input.accountId,
        refreshTokenHash: this.codec.hash(secret),
        userAgent: input.userAgent,
        ipAddress: input.ipAddress,
        expiresAt,
      },
      select: { id: true },
    });
    return { sessionId: session.id, refreshToken: this.codec.format(session.id, secret), expiresAt };
  }

  async rotate(token: ParsedRefreshToken): Promise<CustomerRotationResult> {
    const session = await this.prisma.customerSession.findUnique({
      where: { id: token.sessionId },
      select: {
        id: true,
        customerAccountId: true,
        refreshTokenHash: true,
        expiresAt: true,
        revokedAt: true,
        createdAt: true,
        customerAccount: { select: { isActive: true, deletedAt: true, emailVerifiedAt: true } },
      },
    });
    if (!session) return { status: 'invalid' };
    const accountId = session.customerAccountId;

    if (!this.codec.matches(token.secret, session.refreshTokenHash)) {
      if (session.revokedAt) return { status: 'invalid' };
      await this.revokeById(session.id, 'reuse_detected');
      return { status: 'reuse_detected', accountId, sessionId: session.id };
    }

    const now = new Date();
    const absoluteDeadline = session.createdAt.getTime() + this.settings.customerRefreshAbsoluteTtlMs;
    const unusable =
      session.revokedAt !== null ||
      session.expiresAt <= now ||
      absoluteDeadline <= now.getTime() ||
      !isUsable(session.customerAccount);
    if (unusable) {
      await this.revokeById(session.id, unusableReason(session.customerAccount));
      return { status: 'invalid' };
    }

    const secret = this.codec.generateSecret();
    const expiresAt = new Date(Math.min(now.getTime() + this.settings.customerRefreshIdleTtlMs, absoluteDeadline));
    // Compare-and-swap on the old hash: of two concurrent refreshes, one wins.
    const { count } = await this.prisma.customerSession.updateMany({
      where: { id: session.id, refreshTokenHash: session.refreshTokenHash, revokedAt: null },
      data: { refreshTokenHash: this.codec.hash(secret), expiresAt, lastUsedAt: now },
    });
    if (!count) {
      await this.revokeById(session.id, 'reuse_detected');
      return { status: 'reuse_detected', accountId, sessionId: session.id };
    }
    return { status: 'rotated', accountId, sessionId: session.id, refreshToken: this.codec.format(session.id, secret), expiresAt };
  }

  /** Revokes the session of a current refresh token (logout). Null when the token is not current. */
  async revokeByToken(token: ParsedRefreshToken): Promise<{ accountId: string; sessionId: string } | null> {
    const session = await this.prisma.customerSession.findUnique({
      where: { id: token.sessionId },
      select: { id: true, customerAccountId: true, refreshTokenHash: true, revokedAt: true },
    });
    if (!session || session.revokedAt || !this.codec.matches(token.secret, session.refreshTokenHash)) return null;
    await this.revokeById(session.id, 'logout');
    return { accountId: session.customerAccountId, sessionId: session.id };
  }

  async revokeOwn(accountId: string, sessionId: string): Promise<void> {
    const { count } = await this.prisma.customerSession.updateMany({
      where: { id: sessionId, customerAccountId: accountId, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: 'user_revoked' },
    });
    if (!count) throw new NotFoundException('Session not found');
  }

  async revokeAllForAccount(
    accountId: string,
    options: { exceptSessionId?: string; reason: RevocationReason },
    writer: Writer = this.prisma,
  ): Promise<number> {
    const { count } = await writer.customerSession.updateMany({
      where: {
        customerAccountId: accountId,
        revokedAt: null,
        ...(options.exceptSessionId ? { id: { not: options.exceptSessionId } } : {}),
      },
      data: { revokedAt: new Date(), revokedReason: options.reason },
    });
    return count;
  }

  async listActive(accountId: string, currentSessionId: string): Promise<SessionResponse[]> {
    const sessions = await this.prisma.customerSession.findMany({
      where: { customerAccountId: accountId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, userAgent: true, ipAddress: true, createdAt: true, expiresAt: true },
    });
    return sessions.map((session) => ({
      ...session,
      createdAt: session.createdAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
      current: session.id === currentSessionId,
    }));
  }

  private async revokeById(sessionId: string, reason: RevocationReason): Promise<void> {
    await this.prisma.customerSession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
  }
}
