import { ForbiddenException, HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import type { AuthenticatedCustomer } from '../../common/auth/authenticated-customer.js';
import type { RequestMetadata } from '../../common/auth/decorators.js';
import { PasswordHasherService } from '../../common/security/password-hasher.service.js';
import { RefreshTokenCodec } from '../../common/security/refresh-token.codec.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService, type AuditAction } from '../audit/audit.service.js';
import type { LoginDto } from '../auth/dto/auth.dto.js';
import {
  clientKeyOf,
  LoginAttemptsService,
  type LoginClient,
  type LoginFailureReason,
  type ReservedAttempt,
} from '../auth/login-attempts.service.js';
import { CustomerGrantsService, type CustomerGrant } from './customer-grants.service.js';
import { CustomerSessionsService } from './customer-sessions.service.js';

/** Same message for every credential failure: never reveal whether an address has an account. */
const INVALID_CREDENTIALS = 'Invalid email or password';
const INVALID_REFRESH = 'Invalid or expired session';
/** Keeps customer lockout counters apart from staff ones for the same address. */
const CUSTOMER_IDENTITY_PREFIX = 'customer:';
const TRANSACTION_TIMEOUT_MS = 10_000;
const TRANSACTION_OPTIONS = { timeout: TRANSACTION_TIMEOUT_MS } as const;

type Candidate = {
  id: string;
  passwordHash: string | null;
  isActive: boolean;
  emailVerifiedAt: Date | null;
};

type Attempt = { identityKey: string; client: LoginClient; meta: RequestMetadata };

/**
 * Customer sign-in, refresh and sign-out. Same protections as staff sign-in
 * (reserve-then-count lockout per client and per address, generic errors,
 * a full Argon2 verification even for unknown addresses), on customer
 * sessions and a customer-only lockout key.
 */
@Injectable()
export class CustomerAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hasher: PasswordHasherService,
    private readonly codec: RefreshTokenCodec,
    private readonly loginAttempts: LoginAttemptsService,
    private readonly sessions: CustomerSessionsService,
    private readonly grants: CustomerGrantsService,
    private readonly audit: AuditService,
  ) {}

  async login(credentials: LoginDto, meta: RequestMetadata): Promise<CustomerGrant> {
    const attempt: Attempt = {
      identityKey: this.loginAttempts.identityKey(`${CUSTOMER_IDENTITY_PREFIX}${credentials.email}`),
      client: { clientKey: clientKeyOf(meta.ipAddress) },
      meta,
    };
    const account = await this.prisma.customerAccount.findFirst({
      where: { email: credentials.email, deletedAt: null },
      select: { id: true, passwordHash: true, isActive: true, emailVerifiedAt: true },
    });
    // userId is a staff foreign key: customers have no "known client" exemption.
    const reserved = await this.loginAttempts.reserve({
      identityKey: attempt.identityKey,
      client: attempt.client,
      userId: null,
      ipAddress: meta.ipAddress,
    });
    try {
      return await this.completeLogin(reserved, attempt, account, credentials.password);
    } catch (error: unknown) {
      // A server-side failure must not count as a wrong password.
      await this.loginAttempts.abandon(reserved.attemptId);
      throw error;
    }
  }

  async refresh(rawToken: string | undefined, meta: RequestMetadata): Promise<CustomerGrant> {
    const token = this.codec.parse(rawToken);
    if (!token) throw new UnauthorizedException(INVALID_REFRESH);
    const result = await this.sessions.rotate(token);
    if (result.status === 'reuse_detected') {
      await this.record('customer.refresh_reuse_detected', result.accountId, meta, { sessionId: result.sessionId });
      throw new UnauthorizedException(INVALID_REFRESH);
    }
    if (result.status === 'invalid') throw new UnauthorizedException(INVALID_REFRESH);
    return this.grants.grant(result.accountId, result);
  }

  async logout(rawToken: string | undefined, meta: RequestMetadata): Promise<void> {
    const token = this.codec.parse(rawToken);
    const revoked = token ? await this.sessions.revokeByToken(token) : null;
    if (revoked) await this.record('customer.logout', revoked.accountId, meta, { sessionId: revoked.sessionId });
  }

  async logoutAll(customer: AuthenticatedCustomer, meta: RequestMetadata): Promise<void> {
    const revoked = await this.sessions.revokeAllForAccount(customer.id, { reason: 'logout_all' });
    await this.record('customer.logout', customer.id, meta, { revokedSessions: revoked });
  }

  private async completeLogin(
    reserved: ReservedAttempt,
    attempt: Attempt,
    account: Candidate | null,
    password: string,
  ): Promise<CustomerGrant> {
    if (reserved.blocked) {
      await this.loginAttempts.settle(reserved.attemptId, 'blocked');
      await this.record('customer.login_blocked', account?.id ?? null, attempt.meta, { identityKey: attempt.identityKey });
      throw new HttpException('Too many failed sign-in attempts. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
    }

    // Before verification the password lives only in the pending sign-up.
    const candidate = account && !account.passwordHash && !account.emailVerifiedAt
      ? { ...account, passwordHash: await this.pendingPasswordHash(account.id) }
      : account;
    const failure = await this.checkCredentials(candidate, password);
    if (failure || !account) {
      const reason = failure ?? 'unknown_email';
      await this.loginAttempts.settle(reserved.attemptId, 'failure', reason);
      await this.record('customer.login_failed', account?.id ?? null, attempt.meta, {
        reason,
        identityKey: attempt.identityKey,
        clientKey: attempt.client.clientKey,
      });
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    // Told only after a correct password: no enumeration of unverified addresses.
    if (!account.emailVerifiedAt) {
      await this.loginAttempts.settle(reserved.attemptId, 'failure', 'email_not_verified');
      throw new ForbiddenException({
        message: 'Confirm your e-mail address first: use the link we sent you.',
        code: 'email_not_verified',
      });
    }

    const session = await this.prisma.$transaction(async (tx) => {
      await tx.customerAccount.update({ where: { id: account.id }, data: { lastLoginAt: new Date() } });
      const issued = await this.sessions.create(
        { accountId: account.id, userAgent: attempt.meta.userAgent, ipAddress: attempt.meta.ipAddress },
        tx,
      );
      await this.audit.record(
        {
          actorId: null,
          actorType: 'customer',
          action: 'customer.login_succeeded',
          entityType: 'customer_account',
          entityId: account.id,
          after: { sessionId: issued.sessionId, clientKey: attempt.client.clientKey },
          ipAddress: attempt.meta.ipAddress,
        },
        tx,
      );
      await this.loginAttempts.settle(reserved.attemptId, 'success', undefined, tx);
      return issued;
    }, TRANSACTION_OPTIONS);
    return this.grants.grant(account.id, session);
  }

  /** A full Argon2 verification runs in every case, against a dummy hash when there is nothing to check. */
  private async checkCredentials(account: Candidate | null, password: string): Promise<LoginFailureReason | null> {
    if (!account?.passwordHash) {
      await this.hasher.verifyAgainstDummy(password);
      return account ? 'bad_password' : 'unknown_email';
    }
    if (!(await this.hasher.verify(account.passwordHash, password))) return 'bad_password';
    return account.isActive ? null : 'inactive';
  }

  /** Password of the latest pending sign-up of an unverified account, if a usable link exists. */
  private async pendingPasswordHash(accountId: string): Promise<string | null> {
    const token = await this.prisma.accountToken.findFirst({
      where: { customerAccountId: accountId, purpose: 'verify_email', usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      select: { pendingRegistration: true },
    });
    const pending = token?.pendingRegistration;
    return typeof pending === 'object' && pending !== null && 'passwordHash' in pending && typeof pending.passwordHash === 'string'
      ? pending.passwordHash
      : null;
  }

  /** Audit rows name the account id, never the e-mail (audit_logs cannot be erased). */
  private async record(
    action: AuditAction,
    accountId: string | null,
    meta: RequestMetadata,
    after: Record<string, unknown>,
  ): Promise<void> {
    await this.audit.recordSafely({
      actorId: null,
      actorType: 'customer',
      action,
      entityType: 'customer_account',
      entityId: accountId ?? 'unknown',
      after,
      ipAddress: meta.ipAddress,
    });
  }
}
