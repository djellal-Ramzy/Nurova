import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type {
  AccessTokenResponse,
  CurrentUserResponse,
} from '@nuvora/contracts';
import { normalizeEmail } from '@nuvora/validation';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import type { RequestMetadata } from '../../common/auth/decorators.js';
import { AuthSettings } from '../../common/security/auth-settings.js';
import { PasswordHasherService } from '../../common/security/password-hasher.service.js';
import { PasswordPolicyService } from '../../common/security/password-policy.service.js';
import { RefreshTokenCodec } from '../../common/security/refresh-token.codec.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { SessionsService } from '../sessions/sessions.service.js';
import { toUserResponse, USER_PUBLIC_SELECT } from '../users/user.presenter.js';
import { AccessTokenService } from './access-token.service.js';
import { AuthenticatedUserLoader } from './authenticated-user.loader.js';
import type { ChangePasswordDto, LoginDto } from './dto/auth.dto.js';
import {
  clientKeyOf,
  LoginAttemptsService,
  type LoginClient,
  type LoginFailureReason,
  type ReservedAttempt,
} from './login-attempts.service.js';

/** Same message for every credential failure: never reveal whether an e-mail exists. */
const INVALID_CREDENTIALS = 'Invalid email or password';
const INVALID_REFRESH = 'Invalid or expired session';
/** Explicit bound for the sign-in and password-change write transactions. */
const TRANSACTION_TIMEOUT_MS = 10_000;
const TRANSACTION_OPTIONS = { timeout: TRANSACTION_TIMEOUT_MS } as const;

/** The account row a sign-in is checked against. */
type LoginCandidate = {
  id: string;
  passwordHash: string;
  isActive: boolean;
  deletedAt: Date | null;
  totpEnabled: boolean;
};

export type SessionGrant = {
  body: AccessTokenResponse;
  refreshToken: string;
  refreshExpiresAt: Date;
};

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hasher: PasswordHasherService,
    private readonly passwordPolicy: PasswordPolicyService,
    private readonly sessions: SessionsService,
    private readonly accessTokens: AccessTokenService,
    private readonly userLoader: AuthenticatedUserLoader,
    private readonly loginAttempts: LoginAttemptsService,
    private readonly codec: RefreshTokenCodec,
    private readonly audit: AuditService,
    private readonly settings: AuthSettings,
  ) {}

  async login(
    credentials: LoginDto,
    meta: RequestMetadata,
  ): Promise<SessionGrant> {
    const email = normalizeEmail(credentials.email);
    const identityKey = this.loginAttempts.identityKey(email);
    const client = { clientKey: clientKeyOf(meta.ipAddress) };
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        passwordHash: true,
        isActive: true,
        deletedAt: true,
        totpEnabled: true,
      },
    });

    const attempt = await this.loginAttempts.reserve({
      identityKey,
      client,
      userId: user?.id ?? null,
      ipAddress: meta.ipAddress,
    });
    try {
      return await this.completeLogin(attempt, { user, identityKey, client, credentials, meta });
    } catch (error: unknown) {
      // A server-side failure (or a crash before this line) must not count
      // as a failed password: the attempt becomes "error". Settled attempts
      // (blocked, failure, success) are left as they are.
      await this.loginAttempts.abandon(attempt.attemptId);
      throw error;
    }
  }

  private async completeLogin(
    attempt: ReservedAttempt,
    context: {
      user: LoginCandidate | null;
      identityKey: string;
      client: LoginClient;
      credentials: LoginDto;
      meta: RequestMetadata;
    },
  ): Promise<SessionGrant> {
    const { user, identityKey, client, credentials, meta } = context;
    if (attempt.blocked) {
      await this.loginAttempts.settle(attempt.attemptId, 'blocked');
      await this.audit.recordSafely({
        actorId: user?.id ?? null,
        actorType: 'user',
        action: 'auth.login_blocked',
        entityType: 'auth_identity',
        entityId: identityKey,
        ipAddress: meta.ipAddress,
      });
      throw new HttpException(
        'Too many failed sign-in attempts. Try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const failure = await this.checkCredentials(user, credentials.password);
    if (failure || !user) {
      const reason = failure ?? 'unknown_email';
      await this.loginAttempts.settle(attempt.attemptId, 'failure', reason);
      await this.loginAttempts.auditFailure({
        identityKey,
        userId: user?.id ?? null,
        reason,
        client,
        ipAddress: meta.ipAddress,
      });
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    // Fail closed: TOTP is modelled in the schema but no second-factor flow
    // exists yet, so an account that enabled it must not sign in with a
    // password alone. Reached only after a correct password: no enumeration.
    if (user.totpEnabled) {
      // Counted as a failure: a right password alone must not reset the
      // lockout of an account that requires a second factor.
      await this.loginAttempts.settle(attempt.attemptId, 'failure', 'mfa_required');
      throw new ForbiddenException({
        message:
          'Two-factor authentication is enabled on this account but not supported yet.',
        code: 'mfa_unsupported',
      });
    }

    const upgradedHash = this.hasher.needsRehash(user.passwordHash)
      ? await this.hasher.hash(credentials.password)
      : undefined;

    const issued = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          lastLoginAt: new Date(),
          ...(upgradedHash ? { passwordHash: upgradedHash } : {}),
        },
      });
      const session = await this.sessions.create(
        {
          userId: user.id,
          userAgent: meta.userAgent,
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      await this.audit.record(
        {
          actorId: user.id,
          action: 'auth.login_succeeded',
          entityType: 'user',
          entityId: user.id,
          after: {
            sessionId: session.sessionId,
            userAgent: meta.userAgent,
            clientKey: client.clientKey,
          },
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      // Settled with the session: both commit, or the attempt stays pending and is abandoned.
      await this.loginAttempts.settle(attempt.attemptId, 'success', undefined, tx);
      return session;
    }, TRANSACTION_OPTIONS);

    return this.grant(
      user.id,
      issued.sessionId,
      issued.refreshToken,
      issued.expiresAt,
    );
  }

  async refresh(
    rawToken: string | undefined,
    meta: RequestMetadata,
  ): Promise<SessionGrant> {
    const token = this.codec.parse(rawToken);
    if (!token) throw new UnauthorizedException(INVALID_REFRESH);

    const result = await this.sessions.rotate(token);
    if (result.status === 'reuse_detected') {
      await this.audit.recordSafely({
        actorId: result.userId,
        action: 'auth.refresh_reuse_detected',
        entityType: 'session',
        entityId: result.sessionId,
        after: { revoked: true },
        ipAddress: meta.ipAddress,
      });
      throw new UnauthorizedException(INVALID_REFRESH);
    }
    if (result.status === 'invalid')
      throw new UnauthorizedException(INVALID_REFRESH);

    return this.grant(
      result.userId,
      result.sessionId,
      result.refreshToken,
      result.expiresAt,
    );
  }

  async logout(
    rawToken: string | undefined,
    meta: RequestMetadata,
  ): Promise<void> {
    const token = this.codec.parse(rawToken);
    const revoked = token ? await this.sessions.revokeByToken(token) : null;
    if (!revoked) return;
    await this.audit.recordSafely({
      actorId: revoked.userId,
      action: 'auth.logout',
      entityType: 'session',
      entityId: revoked.sessionId,
      ipAddress: meta.ipAddress,
    });
  }

  async logoutEverywhere(
    actor: AuthenticatedUser,
    meta: RequestMetadata,
  ): Promise<number> {
    const revokedCount = await this.sessions.revokeAllForUser(actor.id, {
      reason: 'logout_all',
    });
    await this.audit.recordSafely({
      actorId: actor.id,
      action: 'auth.logout_all',
      entityType: 'user',
      entityId: actor.id,
      after: { revokedSessions: revokedCount },
      ipAddress: meta.ipAddress,
    });
    return revokedCount;
  }

  async currentUser(actor: AuthenticatedUser): Promise<CurrentUserResponse> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: actor.id },
      select: USER_PUBLIC_SELECT,
    });
    return {
      ...toUserResponse(user),
      permissions: [...actor.permissions].sort(),
      sessionId: actor.sessionId,
    };
  }

  /** Keeps the current session; every other session of the user is revoked. */
  async changePassword(
    actor: AuthenticatedUser,
    input: ChangePasswordDto,
    meta: RequestMetadata,
  ): Promise<void> {
    const { passwordHash } = await this.prisma.user.findUniqueOrThrow({
      where: { id: actor.id },
      select: { passwordHash: true },
    });
    if (!(await this.hasher.verify(passwordHash, input.currentPassword))) {
      throw new ForbiddenException({
        message: 'Current password is incorrect',
        code: 'invalid_current_password',
      });
    }
    if (input.newPassword === input.currentPassword) {
      throw new BadRequestException({
        message: 'New password must differ from the current one',
        code: 'password_unchanged',
      });
    }
    this.passwordPolicy.assertAcceptable(input.newPassword, {
      email: actor.email,
      fullName: actor.fullName,
    });

    const newHash = await this.hasher.hash(input.newPassword);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: actor.id },
        data: { passwordHash: newHash },
      });
      const revokedSessions = await this.sessions.revokeAllForUser(
        actor.id,
        { exceptSessionId: actor.sessionId, reason: 'password_changed' },
        tx,
      );
      await this.audit.record(
        {
          actorId: actor.id,
          action: 'auth.password_changed',
          entityType: 'user',
          entityId: actor.id,
          after: { revokedSessions },
          ipAddress: meta.ipAddress,
        },
        tx,
      );
    }, TRANSACTION_OPTIONS);
  }

  /** Always runs a full Argon2 verification so timing does not reveal account state. */
  private async checkCredentials(
    user: {
      passwordHash: string;
      isActive: boolean;
      deletedAt: Date | null;
    } | null,
    password: string,
  ): Promise<LoginFailureReason | null> {
    if (!user) {
      await this.hasher.verifyAgainstDummy(password);
      return 'unknown_email';
    }
    const passwordMatches = await this.hasher.verify(
      user.passwordHash,
      password,
    );
    if (user.deletedAt) return 'deleted';
    if (!passwordMatches) return 'bad_password';
    if (!user.isActive) return 'inactive';
    return null;
  }

  private async grant(
    userId: string,
    sessionId: string,
    refreshToken: string,
    refreshExpiresAt: Date,
  ): Promise<SessionGrant> {
    const actor = await this.userLoader.load(sessionId, userId);
    if (!actor) throw new UnauthorizedException(INVALID_REFRESH);
    return {
      body: {
        accessToken: await this.accessTokens.sign(userId, sessionId),
        tokenType: 'Bearer',
        expiresIn: this.settings.accessTokenTtlSeconds,
        user: await this.currentUser(actor),
      },
      refreshToken,
      refreshExpiresAt,
    };
  }
}
