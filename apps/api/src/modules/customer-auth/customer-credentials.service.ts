import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@nuvora/database';
import type { AuthenticatedCustomer } from '../../common/auth/authenticated-customer.js';
import type { RequestMetadata } from '../../common/auth/decorators.js';
import { MS_PER_DAY, MS_PER_MINUTE } from '../../common/security/auth-settings.js';
import { PasswordHasherService } from '../../common/security/password-hasher.service.js';
import { PasswordPolicyService } from '../../common/security/password-policy.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AccountTokensService } from '../account-tokens/account-tokens.service.js';
import { AuditService, type AuditAction } from '../audit/audit.service.js';
import { EmailService } from '../email/email.service.js';
import { WebLinksService } from '../email/web-links.service.js';
import { clientKeyOf } from '../auth/login-attempts.service.js';
import { CustomerSessionsService } from './customer-sessions.service.js';

const RESET_TTL_MINUTES = 30;
const RESET_TTL_MS = RESET_TTL_MINUTES * MS_PER_MINUTE;
const EMAIL_CHANGE_TTL_MS = MS_PER_DAY;
const TRANSACTION_TIMEOUT_MS = 10_000;
const TRANSACTION_OPTIONS = { timeout: TRANSACTION_TIMEOUT_MS } as const;
const INVALID_LINK = { message: 'This link is invalid or has expired.', code: 'invalid_or_expired_token' } as const;
const WRONG_PASSWORD = 'The current password is incorrect';

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/**
 * A customer's password and e-mail address, and their sessions.
 * - Forgotten password: always "check your e-mail"; the link (30 min, single
 *   use) also proves the mailbox, so it verifies an unverified account. Every
 *   session ends.
 * - E-mail change: needs the password; applies only when the new address
 *   confirms, then warns the old one and ends every session.
 */
@Injectable()
export class CustomerCredentialsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hasher: PasswordHasherService,
    private readonly policy: PasswordPolicyService,
    private readonly tokens: AccountTokensService,
    private readonly email: EmailService,
    private readonly links: WebLinksService,
    private readonly sessions: CustomerSessionsService,
    private readonly audit: AuditService,
  ) {}

  async forgotPassword(email: string, meta: RequestMetadata): Promise<void> {
    const account = await this.prisma.customerAccount.findFirst({
      where: { email, deletedAt: null, isActive: true },
      select: { id: true, locale: true },
    });
    if (!account) return;
    const subject = { customerAccountId: account.id };
    const requestedFrom = clientKeyOf(meta.ipAddress);
    if (!(await this.tokens.sendingAllowed(subject, 'reset_password', requestedFrom))) return;
    const token = await this.tokens.issue(subject, 'reset_password', RESET_TTL_MS, { requestedFrom });
    await this.email.sendPasswordReset({ email, locale: account.locale }, this.links.link(account.locale, 'reset-password', token));
  }

  async resetPassword(rawToken: string, newPassword: string, meta: RequestMetadata): Promise<void> {
    const account = await this.prisma.$transaction(async (tx) => {
      const consumed = await this.tokens.consume(rawToken, 'reset_password', tx);
      if (!consumed || !('customerAccountId' in consumed.subject)) throw new BadRequestException(INVALID_LINK);
      const found = await tx.customerAccount.findFirst({
        where: { id: consumed.subject.customerAccountId, deletedAt: null, isActive: true },
        select: { id: true, email: true, fullName: true, locale: true, emailVerifiedAt: true },
      });
      if (!found) throw new BadRequestException(INVALID_LINK);
      this.policy.assertAcceptable(newPassword, { email: found.email, fullName: found.fullName });
      await tx.customerAccount.update({
        where: { id: found.id },
        // The link reached this mailbox: an unverified address is now proven.
        data: { passwordHash: await this.hasher.hash(newPassword), emailVerifiedAt: found.emailVerifiedAt ?? new Date() },
      });
      await this.sessions.revokeAllForAccount(found.id, { reason: 'password_reset' }, tx);
      // A pending e-mail change (perhaps an intruder's) must not outlive the reset.
      await this.tokens.revokeOutstanding({ customerAccountId: found.id }, tx);
      await this.record('customer.password_reset', found.id, meta, tx);
      return found;
    }, TRANSACTION_OPTIONS);
    await this.email.sendSecurityNotice({ email: account.email, locale: account.locale }, 'password_reset');
  }

  async changePassword(
    customer: AuthenticatedCustomer,
    input: { currentPassword: string; newPassword: string },
    meta: RequestMetadata,
  ): Promise<void> {
    const account = await this.requirePassword(customer.id, input.currentPassword);
    this.policy.assertAcceptable(input.newPassword, { email: account.email, fullName: account.fullName });
    const passwordHash = await this.hasher.hash(input.newPassword);
    await this.prisma.$transaction(async (tx) => {
      await tx.customerAccount.update({ where: { id: customer.id }, data: { passwordHash } });
      await this.sessions.revokeAllForAccount(
        customer.id,
        { exceptSessionId: customer.sessionId, reason: 'password_changed' },
        tx,
      );
      await this.tokens.revokeOutstanding({ customerAccountId: customer.id }, tx);
      await this.record('customer.password_changed', customer.id, meta, tx);
    }, TRANSACTION_OPTIONS);
    await this.email.sendSecurityNotice({ email: account.email, locale: account.locale }, 'password_changed');
  }

  async requestEmailChange(customer: AuthenticatedCustomer, input: { newEmail: string; password: string }): Promise<void> {
    const account = await this.requirePassword(customer.id, input.password);
    if (input.newEmail === account.email) throw new BadRequestException('This is already your address');
    await this.assertEmailFree(input.newEmail);
    const token = await this.tokens.issue({ customerAccountId: customer.id }, 'change_email', EMAIL_CHANGE_TTL_MS, {
      newEmail: input.newEmail,
    });
    await this.email.sendEmailChange(
      { email: input.newEmail, locale: account.locale },
      this.links.link(account.locale, 'account/confirm-email', token),
    );
  }

  async confirmEmailChange(rawToken: string, meta: RequestMetadata): Promise<void> {
    const previous = await this.prisma.$transaction(async (tx) => {
      const consumed = await this.tokens.consume(rawToken, 'change_email', tx);
      if (!consumed?.newEmail || !('customerAccountId' in consumed.subject)) throw new BadRequestException(INVALID_LINK);
      const account = await tx.customerAccount.findFirst({
        where: { id: consumed.subject.customerAccountId, deletedAt: null, isActive: true },
        select: { id: true, email: true, locale: true },
      });
      if (!account) throw new BadRequestException(INVALID_LINK);
      await this.updateEmail(tx, account.id, consumed.newEmail);
      await this.sessions.revokeAllForAccount(account.id, { reason: 'email_changed' }, tx);
      await this.tokens.revokeOutstanding({ customerAccountId: account.id }, tx);
      await this.record('customer.email_changed', account.id, meta, tx);
      return account;
    }, TRANSACTION_OPTIONS);
    await this.email.sendSecurityNotice({ email: previous.email, locale: previous.locale }, 'email_changed');
  }

  private async requirePassword(accountId: string, password: string) {
    const account = await this.prisma.customerAccount.findUniqueOrThrow({
      where: { id: accountId },
      select: { email: true, fullName: true, locale: true, passwordHash: true },
    });
    if (!account.passwordHash) {
      // Google-only account: same cost as a real check, then refuse.
      await this.hasher.verifyAgainstDummy(password);
      throw new UnauthorizedException(WRONG_PASSWORD);
    }
    if (!(await this.hasher.verify(account.passwordHash, password))) throw new UnauthorizedException(WRONG_PASSWORD);
    return account;
  }

  private async assertEmailFree(email: string): Promise<void> {
    const taken = await this.prisma.customerAccount.count({ where: { email, deletedAt: null } });
    if (taken) throw new ConflictException({ message: 'This address already has an account', code: 'email_taken' });
  }

  /** The partial unique index is the final word if another account took the address meanwhile. */
  private async updateEmail(tx: Prisma.TransactionClient, accountId: string, email: string): Promise<void> {
    try {
      await tx.customerAccount.update({ where: { id: accountId }, data: { email } });
    } catch (error: unknown) {
      if (isUniqueViolation(error)) {
        throw new ConflictException({ message: 'This address already has an account', code: 'email_taken' });
      }
      throw error;
    }
  }

  private async record(action: AuditAction, accountId: string, meta: RequestMetadata, tx: Prisma.TransactionClient): Promise<void> {
    await this.audit.record(
      { actorId: null, actorType: 'customer', action, entityType: 'customer_account', entityId: accountId, ipAddress: meta.ipAddress },
      tx,
    );
  }
}
