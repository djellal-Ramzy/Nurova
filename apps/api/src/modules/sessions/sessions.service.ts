import { Injectable, NotFoundException } from '@nestjs/common';
import type { SessionResponse } from '@nuvora/contracts';
import type { Prisma } from '@nuvora/database';
import { AuthSettings } from '../../common/security/auth-settings.js';
import {
  RefreshTokenCodec,
  type ParsedRefreshToken,
} from '../../common/security/refresh-token.codec.js';
import { PrismaService } from '../../database/prisma.service.js';

type SessionWriter = Pick<Prisma.TransactionClient, 'session'>;

export type IssuedSession = {
  sessionId: string;
  refreshToken: string;
  expiresAt: Date;
};

export type RotationResult =
  | ({ status: 'rotated'; userId: string } & IssuedSession)
  | { status: 'invalid' }
  | { status: 'reuse_detected'; userId: string; sessionId: string };

export type RevocationContext = { userId: string; sessionId: string };

/** Why a session ended, stored in sessions.revoked_reason. */
export type RevocationReason =
  | 'logout'
  | 'logout_all'
  | 'reuse_detected'
  | 'expired'
  | 'user_revoked'
  | 'password_changed'
  | 'password_reset'
  | 'deactivated'
  | 'deleted'
  | 'email_changed'
  | 'admin_revoked';

/**
 * One `sessions` row per signed-in device. The row holds only the HMAC of
 * the current refresh secret; each refresh replaces it (rotation). Presenting
 * a superseded secret for a live session means the token was copied: the
 * whole session is revoked.
 */
@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly codec: RefreshTokenCodec,
    private readonly settings: AuthSettings,
  ) {}

  async create(
    input: {
      userId: string;
      userAgent: string | null;
      ipAddress: string | null;
    },
    writer: SessionWriter = this.prisma,
  ): Promise<IssuedSession> {
    const secret = this.codec.generateSecret();
    const now = Date.now();
    const expiresAt = new Date(
      Math.min(
        now + this.settings.refreshIdleTtlMs,
        now + this.settings.refreshAbsoluteTtlMs,
      ),
    );
    const session = await writer.session.create({
      data: {
        userId: input.userId,
        refreshTokenHash: this.codec.hash(secret),
        userAgent: input.userAgent,
        ipAddress: input.ipAddress,
        expiresAt,
      },
      select: { id: true },
    });
    return {
      sessionId: session.id,
      refreshToken: this.codec.format(session.id, secret),
      expiresAt,
    };
  }

  async rotate(token: ParsedRefreshToken): Promise<RotationResult> {
    const session = await this.prisma.session.findUnique({
      where: { id: token.sessionId },
      select: {
        id: true,
        userId: true,
        refreshTokenHash: true,
        expiresAt: true,
        revokedAt: true,
        createdAt: true,
        user: { select: { isActive: true, deletedAt: true } },
      },
    });
    if (!session) return { status: 'invalid' };

    if (!this.codec.matches(token.secret, session.refreshTokenHash)) {
      if (session.revokedAt) return { status: 'invalid' };
      await this.revokeById(session.id, 'reuse_detected');
      return {
        status: 'reuse_detected',
        userId: session.userId,
        sessionId: session.id,
      };
    }

    const now = new Date();
    const absoluteDeadline =
      session.createdAt.getTime() + this.settings.refreshAbsoluteTtlMs;
    const unusable =
      session.revokedAt !== null ||
      session.expiresAt <= now ||
      absoluteDeadline <= now.getTime() ||
      !session.user.isActive ||
      session.user.deletedAt !== null;
    if (unusable) {
      await this.revokeById(session.id, unusableReason(session));
      return { status: 'invalid' };
    }

    const secret = this.codec.generateSecret();
    const expiresAt = new Date(
      Math.min(
        now.getTime() + this.settings.refreshIdleTtlMs,
        absoluteDeadline,
      ),
    );
    // Compare-and-swap on the old hash: of two concurrent refreshes with the
    // same token, exactly one wins; the loser is a reuse by definition.
    const { count } = await this.prisma.session.updateMany({
      where: {
        id: session.id,
        refreshTokenHash: session.refreshTokenHash,
        revokedAt: null,
      },
      data: { refreshTokenHash: this.codec.hash(secret), expiresAt, lastUsedAt: now },
    });
    if (!count) {
      await this.revokeById(session.id, 'reuse_detected');
      return {
        status: 'reuse_detected',
        userId: session.userId,
        sessionId: session.id,
      };
    }

    return {
      status: 'rotated',
      userId: session.userId,
      sessionId: session.id,
      refreshToken: this.codec.format(session.id, secret),
      expiresAt,
    };
  }

  /** Revokes the session the refresh token belongs to, if the token is current. */
  async revokeByToken(
    token: ParsedRefreshToken,
  ): Promise<RevocationContext | null> {
    const session = await this.prisma.session.findUnique({
      where: { id: token.sessionId },
      select: {
        id: true,
        userId: true,
        refreshTokenHash: true,
        revokedAt: true,
      },
    });
    if (
      !session ||
      session.revokedAt ||
      !this.codec.matches(token.secret, session.refreshTokenHash)
    ) {
      return null;
    }
    await this.revokeById(session.id, 'logout');
    return { userId: session.userId, sessionId: session.id };
  }

  async revokeOwn(userId: string, sessionId: string): Promise<void> {
    const { count } = await this.prisma.session.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: 'user_revoked' },
    });
    if (!count) throw new NotFoundException('Session not found');
  }

  async revokeAllForUser(
    userId: string,
    options: { exceptSessionId?: string; reason: RevocationReason },
    writer: SessionWriter = this.prisma,
  ): Promise<number> {
    const { count } = await writer.session.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(options.exceptSessionId
          ? { id: { not: options.exceptSessionId } }
          : {}),
      },
      data: { revokedAt: new Date(), revokedReason: options.reason },
    });
    return count;
  }

  async listActive(
    userId: string,
    currentSessionId: string,
  ): Promise<SessionResponse[]> {
    const sessions = await this.prisma.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        userAgent: true,
        ipAddress: true,
        createdAt: true,
        expiresAt: true,
      },
    });
    return sessions.map((session) => ({
      ...session,
      createdAt: session.createdAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
      current: session.id === currentSessionId,
    }));
  }

  private async revokeById(sessionId: string, reason: RevocationReason): Promise<void> {
    await this.prisma.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
  }
}

/** A session refused at refresh time for a reason other than token reuse. */
const unusableReason = (session: {
  user: { isActive: boolean; deletedAt: Date | null };
}): RevocationReason => {
  if (session.user.deletedAt) return 'deleted';
  if (!session.user.isActive) return 'deactivated';
  return 'expired';
};
