import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { normalizeEmail } from '@nuvora/validation';
import type { Prisma } from '@nuvora/database';
import type { RequestMetadata } from '../../common/auth/decorators.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService, type AuditAction } from '../audit/audit.service.js';
import { CustomerGrantsService, type CustomerGrant } from '../customer-auth/customer-grants.service.js';
import { CustomerSessionsService } from '../customer-auth/customer-sessions.service.js';
import { EmailService } from '../email/email.service.js';
import { resolveEmailLocale } from '../email/templates/render.js';
import type { GoogleFlow } from './google-flow-cookie.js';
import { GoogleOidc, type GoogleProfile } from './google-oidc.js';

const RANDOM_BYTES = 32;
const PROVIDER = 'google';
const MAX_NAME_LENGTH = 100;
const TRANSACTION_TIMEOUT_MS = 10_000;
const TRANSACTION_OPTIONS = { timeout: TRANSACTION_TIMEOUT_MS } as const;

/** Any refusal of a Google sign-in; the browser only ever sees "error=google". */
export class GoogleSignInRefused extends Error {}

export type GoogleSignInResult = { grant: CustomerGrant; onboardingComplete: boolean };

type Resolved = { accountId: string; linkedNow: boolean; email: string; locale: string };

const random = (): string => randomBytes(RANDOM_BYTES).toString('base64url');

const sameString = (a: string, b: string): boolean => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

/**
 * "Continue with Google" for customers. The Google account (matched by its
 * stable `sub`) signs into the customer account it is linked to. A new
 * Google account links to the customer account with the same address, since
 * Google has proven control of that mailbox; when that account was never
 * verified, whoever registered it loses it (password removed, sessions
 * ended). Otherwise a new verified account is created, without a password,
 * and must accept the terms on a welcome screen.
 */
@Injectable()
export class CustomerGoogleService {
  constructor(
    private readonly google: GoogleOidc,
    private readonly prisma: PrismaService,
    private readonly sessions: CustomerSessionsService,
    private readonly grants: CustomerGrantsService,
    private readonly email: EmailService,
    private readonly audit: AuditService,
  ) {}

  get enabled(): boolean {
    return this.google.enabled;
  }

  start(redirectUri: string, locale: string): { url: string; flow: Omit<GoogleFlow, 'exp'> } {
    const flow = { state: random(), nonce: random(), codeVerifier: random(), locale: resolveEmailLocale(locale) };
    const codeChallenge = createHash('sha256').update(flow.codeVerifier).digest('base64url');
    return { url: this.google.authorizationUrl({ redirectUri, state: flow.state, nonce: flow.nonce, codeChallenge }), flow };
  }

  async complete(callbackUrl: URL, flow: GoogleFlow | null, meta: RequestMetadata): Promise<GoogleSignInResult> {
    const state = callbackUrl.searchParams.get('state') ?? '';
    if (!flow || !sameString(state, flow.state)) throw new GoogleSignInRefused('state');
    const profile = await this.exchange(callbackUrl, flow);
    if (!profile.emailVerified) throw new GoogleSignInRefused('email not verified by Google');

    const { resolved, session, onboardingComplete } = await this.prisma.$transaction(async (tx) => {
      const found = await this.resolve(tx, profile, flow.locale);
      const issued = await this.sessions.create({ accountId: found.accountId, userAgent: meta.userAgent, ipAddress: meta.ipAddress }, tx);
      const account = await tx.customerAccount.update({
        where: { id: found.accountId },
        data: { lastLoginAt: new Date() },
        select: { onboardingCompletedAt: true },
      });
      await this.record(tx, found.linkedNow ? 'customer.google_linked' : 'customer.google_login_succeeded', found.accountId, meta);
      return { resolved: found, session: issued, onboardingComplete: account.onboardingCompletedAt !== null };
    }, TRANSACTION_OPTIONS);

    if (resolved.linkedNow) await this.email.sendSecurityNotice({ email: resolved.email, locale: resolved.locale }, 'google_linked');
    return { grant: await this.grants.grant(resolved.accountId, session), onboardingComplete };
  }

  private async exchange(callbackUrl: URL, flow: GoogleFlow): Promise<GoogleProfile> {
    try {
      return await this.google.exchange({ callbackUrl, codeVerifier: flow.codeVerifier, nonce: flow.nonce, state: flow.state });
    } catch (error: unknown) {
      throw new GoogleSignInRefused('code exchange failed', { cause: error });
    }
  }

  private async resolve(tx: Prisma.TransactionClient, profile: GoogleProfile, locale: string): Promise<Resolved> {
    const identity = await tx.customerIdentity.findUnique({
      where: { provider_subject: { provider: PROVIDER, subject: profile.sub } },
      select: { id: true, customerAccount: { select: { id: true, email: true, locale: true, isActive: true, deletedAt: true } } },
    });
    if (identity) {
      const account = identity.customerAccount;
      if (!account.isActive || account.deletedAt) throw new GoogleSignInRefused('account unavailable');
      await tx.customerIdentity.update({ where: { id: identity.id }, data: { lastUsedAt: new Date() } });
      return { accountId: account.id, linkedNow: false, email: account.email, locale: account.locale };
    }

    const email = normalizeEmail(profile.email);
    const existing = await tx.customerAccount.findFirst({
      where: { email, deletedAt: null },
      select: { id: true, isActive: true, emailVerifiedAt: true, locale: true },
    });
    if (existing && !existing.isActive) throw new GoogleSignInRefused('account unavailable');
    const accountId = existing ? await this.claim(tx, existing) : await this.create(tx, profile, email, locale);
    await tx.customerIdentity.create({
      data: { provider: PROVIDER, subject: profile.sub, customerAccountId: accountId, emailAtLink: email, lastUsedAt: new Date() },
    });
    return { accountId, linkedNow: existing !== null, email, locale: existing?.locale ?? locale };
  }

  /** An unverified holder of this address loses it: Google just proved who controls the mailbox. */
  private async claim(tx: Prisma.TransactionClient, account: { id: string; emailVerifiedAt: Date | null }): Promise<string> {
    if (account.emailVerifiedAt) return account.id;
    await tx.customerAccount.update({
      where: { id: account.id },
      data: { emailVerifiedAt: new Date(), passwordHash: null, onboardingCompletedAt: null },
    });
    await this.sessions.revokeAllForAccount(account.id, { reason: 'password_reset' }, tx);
    return account.id;
  }

  private async create(tx: Prisma.TransactionClient, profile: GoogleProfile, email: string, locale: string): Promise<string> {
    const fallbackName = email.split('@')[0] ?? email;
    const account = await tx.customerAccount.create({
      data: {
        email,
        fullName: (profile.name?.trim() || fallbackName).slice(0, MAX_NAME_LENGTH),
        locale: resolveEmailLocale(locale),
        emailVerifiedAt: new Date(),
      },
      select: { id: true },
    });
    return account.id;
  }

  private async record(tx: Prisma.TransactionClient, action: AuditAction, accountId: string, meta: RequestMetadata): Promise<void> {
    await this.audit.record(
      { actorId: null, actorType: 'customer', action, entityType: 'customer_account', entityId: accountId, ipAddress: meta.ipAddress },
      tx,
    );
  }
}
