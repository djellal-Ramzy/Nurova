import { BadRequestException, Injectable } from '@nestjs/common';
import type { RequestMetadata } from '../../common/auth/decorators.js';
import { MS_PER_MINUTE } from '../../common/security/auth-settings.js';
import { PasswordHasherService } from '../../common/security/password-hasher.service.js';
import { PasswordPolicyService } from '../../common/security/password-policy.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AccountTokensService } from '../account-tokens/account-tokens.service.js';
import { AuditService } from '../audit/audit.service.js';
import { EmailService } from '../email/email.service.js';
import { WebLinksService } from '../email/web-links.service.js';
import { SessionsService } from '../sessions/sessions.service.js';
import { clientKeyOf } from './login-attempts.service.js';

const OWNER_ROLE = 'owner';
const RESET_TTL_MINUTES = 30;
const RESET_TTL_MS = RESET_TTL_MINUTES * MS_PER_MINUTE;
const TRANSACTION_TIMEOUT_MS = 10_000;
const TRANSACTION_OPTIONS = { timeout: TRANSACTION_TIMEOUT_MS } as const;
const INVALID_LINK = { message: 'This link is invalid or has expired.', code: 'invalid_or_expired_token' } as const;

/** An owner who can receive a reset link: live, active, and without a second factor (fail closed). */
const RECOVERABLE_OWNER = { deletedAt: null, isActive: true, totpEnabled: false, role: { key: OWNER_ROLE } } as const;

/**
 * "Forgot password?" on the back-office login, for the owner only: other
 * staff members ask the owner, who resets their password. Every address
 * gets the same answer; a link (30 min, single use, 3 per hour) goes only to
 * an active owner without TOTP. Using it ends every owner session.
 */
@Injectable()
export class OwnerRecoveryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hasher: PasswordHasherService,
    private readonly policy: PasswordPolicyService,
    private readonly tokens: AccountTokensService,
    private readonly email: EmailService,
    private readonly links: WebLinksService,
    private readonly sessions: SessionsService,
    private readonly audit: AuditService,
  ) {}

  async requestReset(email: string, meta: RequestMetadata): Promise<void> {
    const owner = await this.prisma.user.findFirst({ where: { email, ...RECOVERABLE_OWNER }, select: { id: true, locale: true } });
    if (!owner) return;
    const subject = { userId: owner.id };
    const requestedFrom = clientKeyOf(meta.ipAddress);
    if (!(await this.tokens.sendingAllowed(subject, 'reset_password', requestedFrom))) return;
    const token = await this.tokens.issue(subject, 'reset_password', RESET_TTL_MS, { requestedFrom });
    await this.email.sendPasswordReset({ email, locale: owner.locale }, this.links.link(owner.locale, 'staff/reset-password', token));
    await this.audit.recordSafely({
      actorId: owner.id,
      action: 'auth.password_reset_requested',
      entityType: 'user',
      entityId: owner.id,
      ipAddress: meta.ipAddress,
    });
  }

  async reset(rawToken: string, newPassword: string, meta: RequestMetadata): Promise<void> {
    const owner = await this.prisma.$transaction(async (tx) => {
      const consumed = await this.tokens.consume(rawToken, 'reset_password', tx);
      if (!consumed || !('userId' in consumed.subject)) throw new BadRequestException(INVALID_LINK);
      // Re-checked at use: the account may have changed since the link was sent.
      const found = await tx.user.findFirst({
        where: { id: consumed.subject.userId, ...RECOVERABLE_OWNER },
        select: { id: true, email: true, fullName: true, locale: true },
      });
      if (!found) throw new BadRequestException(INVALID_LINK);
      this.policy.assertAcceptable(newPassword, { email: found.email, fullName: found.fullName });
      await tx.user.update({ where: { id: found.id }, data: { passwordHash: await this.hasher.hash(newPassword) } });
      const revoked = await this.sessions.revokeAllForUser(found.id, { reason: 'password_reset' }, tx);
      await this.tokens.revokeOutstanding({ userId: found.id }, tx);
      await this.audit.record(
        {
          actorId: found.id,
          action: 'auth.password_reset',
          entityType: 'user',
          entityId: found.id,
          after: { via: 'email_link', revokedSessions: revoked },
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      return found;
    }, TRANSACTION_OPTIONS);
    await this.email.sendSecurityNotice({ email: owner.email, locale: owner.locale }, 'password_reset');
  }
}
