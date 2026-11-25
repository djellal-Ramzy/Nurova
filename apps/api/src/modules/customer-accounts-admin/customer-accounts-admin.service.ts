import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { CustomerAccountDetail, CustomerAccountsPage, CustomerAccountSummary } from '@nuvora/contracts';
import type { Prisma } from '@nuvora/database';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import type { RequestMetadata } from '../../common/auth/decorators.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService, type AuditAction } from '../audit/audit.service.js';
import { CustomerRegistrationService } from '../customer-auth/customer-registration.service.js';
import { CustomerSessionsService } from '../customer-auth/customer-sessions.service.js';

const PAGE_SIZE = 25;
const TRANSACTION_TIMEOUT_MS = 10_000;
const TRANSACTION_OPTIONS = { timeout: TRANSACTION_TIMEOUT_MS } as const;

const SUMMARY_SELECT = {
  id: true,
  email: true,
  fullName: true,
  emailVerifiedAt: true,
  isActive: true,
  marketingEmailOptIn: true,
  createdAt: true,
  lastLoginAt: true,
  _count: { select: { identities: true } },
} satisfies Prisma.CustomerAccountSelect;

type SummaryRow = Prisma.CustomerAccountGetPayload<{ select: typeof SUMMARY_SELECT }>;

const toSummary = (row: SummaryRow): CustomerAccountSummary => ({
  id: row.id,
  email: row.email,
  fullName: row.fullName,
  emailVerified: row.emailVerifiedAt !== null,
  isActive: row.isActive,
  marketingEmailOptIn: row.marketingEmailOptIn,
  hasGoogle: row._count.identities > 0,
  createdAt: row.createdAt.toISOString(),
  lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
});

/**
 * Back-office support of customer accounts. Deleted (anonymised) accounts are
 * invisible. Audit rows name the account id and the staff member, never the
 * customer's e-mail (the audit log cannot be erased).
 */
@Injectable()
export class CustomerAccountsAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: CustomerSessionsService,
    private readonly registration: CustomerRegistrationService,
    private readonly audit: AuditService,
  ) {}

  async list(query: string | undefined, page: number): Promise<CustomerAccountsPage> {
    const term = query?.trim();
    const where: Prisma.CustomerAccountWhereInput = {
      deletedAt: null,
      ...(term
        ? {
            OR: [
              { email: { contains: term, mode: 'insensitive' } },
              { fullName: { contains: term, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.customerAccount.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select: SUMMARY_SELECT,
      }),
      this.prisma.customerAccount.count({ where }),
    ]);
    return { items: rows.map(toSummary), page, pageSize: PAGE_SIZE, total };
  }

  async get(id: string): Promise<CustomerAccountDetail> {
    const row = await this.prisma.customerAccount.findFirst({
      where: { id, deletedAt: null },
      select: { ...SUMMARY_SELECT, phoneE164: true, locale: true, passwordHash: true },
    });
    if (!row) throw new NotFoundException('Customer account not found');
    const activeSessions = await this.prisma.customerSession.count({
      where: { customerAccountId: id, revokedAt: null, expiresAt: { gt: new Date() } },
    });
    return { ...toSummary(row), phone: row.phoneE164, locale: row.locale, hasPassword: row.passwordHash !== null, activeSessions };
  }

  async setStatus(actor: AuthenticatedUser, id: string, isActive: boolean, meta: RequestMetadata): Promise<CustomerAccountDetail> {
    await this.requireLive(id);
    await this.prisma.$transaction(async (tx) => {
      await tx.customerAccount.update({ where: { id }, data: { isActive } });
      const revoked = isActive ? 0 : await this.sessions.revokeAllForAccount(id, { reason: 'deactivated' }, tx);
      await this.record('customer.status_changed', actor, id, meta, { isActive, revokedSessions: revoked }, tx);
    }, TRANSACTION_OPTIONS);
    return this.get(id);
  }

  async revokeSessions(actor: AuthenticatedUser, id: string, meta: RequestMetadata): Promise<void> {
    await this.requireLive(id);
    await this.prisma.$transaction(async (tx) => {
      const revoked = await this.sessions.revokeAllForAccount(id, { reason: 'admin_revoked' }, tx);
      await this.record('customer.sessions_revoked', actor, id, meta, { revokedSessions: revoked }, tx);
    }, TRANSACTION_OPTIONS);
  }

  /** Same limits as the customer's own "resend" (3 links per hour). */
  async resendVerification(actor: AuthenticatedUser, id: string, meta: RequestMetadata): Promise<void> {
    const account = await this.requireLive(id);
    if (account.emailVerifiedAt) throw new ConflictException({ message: 'This address is already verified', code: 'already_verified' });
    await this.registration.resendVerification(account.email, meta);
    await this.audit.recordSafely({
      actorId: actor.id,
      action: 'customer.verification_resent',
      entityType: 'customer_account',
      entityId: id,
      ipAddress: meta.ipAddress,
    });
  }

  private async requireLive(id: string) {
    const account = await this.prisma.customerAccount.findFirst({
      where: { id, deletedAt: null },
      select: { email: true, emailVerifiedAt: true },
    });
    if (!account) throw new NotFoundException('Customer account not found');
    return account;
  }

  private async record(
    action: AuditAction,
    actor: AuthenticatedUser,
    id: string,
    meta: RequestMetadata,
    after: Record<string, unknown>,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await this.audit.record({ actorId: actor.id, action, entityType: 'customer_account', entityId: id, after, ipAddress: meta.ipAddress }, tx);
  }
}
