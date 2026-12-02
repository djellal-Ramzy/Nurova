import { BadRequestException, Injectable } from '@nestjs/common';
import { CUSTOMER_LOCALES, type CustomerLocale } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import type { RequestMetadata } from '../../common/auth/decorators.js';
import { MS_PER_DAY, MS_PER_MINUTE } from '../../common/security/auth-settings.js';
import { clientKeyOf } from '../auth/login-attempts.service.js';
import { PasswordHasherService } from '../../common/security/password-hasher.service.js';
import { PasswordPolicyService } from '../../common/security/password-policy.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AccountTokensService } from '../account-tokens/account-tokens.service.js';
import { AuditService } from '../audit/audit.service.js';
import { EMAIL_CHANNEL, EMAIL_EVENT_PREFIX, EmailService } from '../email/email.service.js';
import { CustomerGrantsService, type CustomerGrant } from './customer-grants.service.js';
import { WebLinksService } from '../email/web-links.service.js';
import { CustomerSessionsService } from './customer-sessions.service.js';
import type { RegisterCustomerDto } from './dto/registration.dto.js';

const VERIFICATION_TTL_MS = MS_PER_DAY;
const MINUTES_PER_HOUR = 60;
const SENDING_WINDOW_MS = MINUTES_PER_HOUR * MS_PER_MINUTE;
/** Verification links or "someone tried to register" notices per address per hour. */
const MAX_MAILS_PER_HOUR = 3;
const TRANSACTION_TIMEOUT_MS = 10_000;
const TRANSACTION_OPTIONS = { timeout: TRANSACTION_TIMEOUT_MS } as const;
const INVALID_LINK = { message: 'This link is invalid or has expired.', code: 'invalid_or_expired_token' } as const;
const PASSWORD_MISMATCH = {
  message: 'This password does not match the sign-up this link was sent for.',
  code: 'verification_password_mismatch',
} as const;
const REGISTRATION_ATTEMPT_EVENT = `${EMAIL_EVENT_PREFIX}registration_attempt`;

/** One sign-up, bound to its own verification link and applied only when that link is used. */
type PendingRegistration = {
  passwordHash: string;
  fullName: string;
  phoneE164: string | null;
  locale: CustomerLocale;
  marketingOptIn: boolean;
  termsVersion: string;
  termsAcceptedAt: string;
};

const isPendingRegistration = (value: unknown): value is PendingRegistration => {
  if (typeof value !== 'object' || value === null) return false;
  const pending = value as Record<string, unknown>; // narrowed to an object above
  return (
    typeof pending.passwordHash === 'string' &&
    typeof pending.fullName === 'string' &&
    (pending.phoneE164 === null || typeof pending.phoneE164 === 'string') &&
    CUSTOMER_LOCALES.some((locale) => locale === pending.locale) &&
    typeof pending.marketingOptIn === 'boolean' &&
    typeof pending.termsVersion === 'string' &&
    typeof pending.termsAcceptedAt === 'string'
  );
};

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/**
 * Customer sign-up with e-mail verification.
 *
 * Nothing about a sign-up is trusted until its link is used: the password,
 * name, phone, language and consent choices travel with the token and are
 * applied at verification. A later sign-up for the same unverified address
 * supersedes the earlier link, so whoever registered an address first cannot
 * keep it (pre-hijacking). Every answer is the same "check your e-mail",
 * whether the address is new, unverified or already a customer.
 */
@Injectable()
export class CustomerRegistrationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hasher: PasswordHasherService,
    private readonly policy: PasswordPolicyService,
    private readonly tokens: AccountTokensService,
    private readonly email: EmailService,
    private readonly sessions: CustomerSessionsService,
    private readonly grants: CustomerGrantsService,
    private readonly audit: AuditService,
    private readonly links: WebLinksService,
  ) {}

  async register(input: RegisterCustomerDto, meta: RequestMetadata): Promise<void> {
    this.policy.assertAcceptable(input.password, { email: input.email, fullName: input.fullName });
    // Hashed whatever the outcome, so every branch costs the same time.
    const pending: PendingRegistration = {
      passwordHash: await this.hasher.hash(input.password),
      fullName: input.fullName,
      phoneE164: input.phone ?? null,
      locale: input.locale,
      marketingOptIn: input.marketingOptIn,
      termsVersion: input.termsVersion,
      termsAcceptedAt: new Date().toISOString(),
    };

    const existing = await this.prisma.customerAccount.findFirst({
      where: { email: input.email, deletedAt: null },
      select: { id: true, emailVerifiedAt: true, locale: true },
    });
    if (existing?.emailVerifiedAt) {
      await this.warnOwner(input.email, existing.locale);
      return;
    }
    const accountId = existing?.id ?? (await this.createPlaceholder(input));
    if (accountId) await this.sendVerification(accountId, input.email, pending, clientKeyOf(meta.ipAddress));
  }

  async resendVerification(email: string, meta: RequestMetadata): Promise<void> {
    const account = await this.prisma.customerAccount.findFirst({
      where: { email, deletedAt: null, emailVerifiedAt: null },
      select: {
        id: true,
        tokens: {
          where: { purpose: 'verify_email', pendingRegistration: { not: Prisma.AnyNull } },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { pendingRegistration: true },
        },
      },
    });
    const pending = account?.tokens[0]?.pendingRegistration;
    if (account && isPendingRegistration(pending)) await this.sendVerification(account.id, email, pending, clientKeyOf(meta.ipAddress));
  }

  /**
   * The link proves the mailbox; the password proves who chose this sign-up.
   * Both are needed: a link triggered by someone else (who registered the
   * address with their own password) cannot verify it for them. A refused
   * password rolls the transaction back, so the link stays usable.
   */
  async verify(rawToken: string, password: string, meta: RequestMetadata): Promise<CustomerGrant> {
    const { accountId, session, email, locale } = await this.prisma.$transaction(async (tx) => {
      const consumed = await this.tokens.consume(rawToken, 'verify_email', tx);
      if (!consumed || !('customerAccountId' in consumed.subject)) throw new BadRequestException(INVALID_LINK);
      const pending = consumed.pendingRegistration;
      const id = consumed.subject.customerAccountId;
      const account = await tx.customerAccount.findFirst({
        where: { id, deletedAt: null, emailVerifiedAt: null, isActive: true },
        select: { id: true, email: true },
      });
      if (!account || !isPendingRegistration(pending)) throw new BadRequestException(INVALID_LINK);
      if (!(await this.hasher.verify(pending.passwordHash, password))) throw new BadRequestException(PASSWORD_MISMATCH);

      const now = new Date();
      await tx.customerAccount.update({
        where: { id },
        data: {
          passwordHash: pending.passwordHash,
          fullName: pending.fullName,
          phoneE164: pending.phoneE164,
          locale: pending.locale,
          marketingEmailOptIn: pending.marketingOptIn,
          marketingOptInAt: pending.marketingOptIn ? now : null,
          termsVersion: pending.termsVersion,
          termsAcceptedAt: new Date(pending.termsAcceptedAt),
          emailVerifiedAt: now,
          onboardingCompletedAt: now,
        },
      });
      await tx.accountConsent.createMany({
        data: [
          { customerAccountId: id, kind: 'terms', granted: true, policyVersion: pending.termsVersion, source: 'signup' },
          { customerAccountId: id, kind: 'marketing_email', granted: pending.marketingOptIn, source: 'signup' },
        ],
      });
      await this.audit.record(
        { actorId: null, actorType: 'customer', action: 'customer.email_verified', entityType: 'customer_account', entityId: id, ipAddress: meta.ipAddress },
        tx,
      );
      const issued = await this.sessions.create({ accountId: id, userAgent: meta.userAgent, ipAddress: meta.ipAddress }, tx);
      return { accountId: id, session: issued, email: account.email, locale: pending.locale };
    }, TRANSACTION_OPTIONS);

    await this.email.sendAccountNotice({ email, locale }, 'welcome');
    return this.grants.grant(accountId, session);
  }

  /** Null when a concurrent sign-up created the account first: that one carries on. */
  private async createPlaceholder(input: RegisterCustomerDto): Promise<string | null> {
    try {
      const account = await this.prisma.customerAccount.create({
        data: { email: input.email, fullName: input.fullName, locale: input.locale },
        select: { id: true },
      });
      return account.id;
    } catch (error: unknown) {
      if (isUniqueViolation(error)) return null;
      throw error;
    }
  }

  private async sendVerification(
    accountId: string,
    email: string,
    pending: PendingRegistration,
    requestedFrom: string,
  ): Promise<void> {
    const subject = { customerAccountId: accountId };
    if (!(await this.tokens.sendingAllowed(subject, 'verify_email', requestedFrom))) return;
    const token = await this.tokens.issue(subject, 'verify_email', VERIFICATION_TTL_MS, {
      pendingRegistration: pending,
      requestedFrom,
    });
    await this.email.sendVerification({ email, locale: pending.locale }, this.links.link(pending.locale, 'account/verify', token));
  }

  /** "Someone tried to register with your address", at most a few times per hour. */
  private async warnOwner(email: string, locale: string): Promise<void> {
    const sent = await this.prisma.notificationMessage.count({
      where: {
        channel: EMAIL_CHANNEL,
        eventKey: REGISTRATION_ATTEMPT_EVENT,
        recipient: email,
        createdAt: { gte: new Date(Date.now() - SENDING_WINDOW_MS) },
      },
    });
    if (sent < MAX_MAILS_PER_HOUR) await this.email.sendSecurityNotice({ email, locale }, 'registration_attempt');
  }
}
