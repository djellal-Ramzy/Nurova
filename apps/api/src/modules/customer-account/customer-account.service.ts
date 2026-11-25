import { BadRequestException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type {
  AccountAddressResponse,
  CustomerOrdersPage,
  CustomerProfileResponse,
} from '@nuvora/contracts';
import type { Prisma } from '@nuvora/database';
import type { AuthenticatedCustomer } from '../../common/auth/authenticated-customer.js';
import type { RequestMetadata } from '../../common/auth/decorators.js';
import { MS_PER_MINUTE } from '../../common/security/auth-settings.js';
import { PasswordHasherService } from '../../common/security/password-hasher.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { CUSTOMER_PROFILE_SELECT, toCustomerProfile } from '../customer-auth/customer-profile.js';
import { CustomerSessionsService } from '../customer-auth/customer-sessions.service.js';
import { EmailService } from '../email/email.service.js';
import type {
  AccountAddressDto,
  OnboardingDto,
  UpdateAccountAddressDto,
  UpdateCustomerProfileDto,
} from './dto/customer-account.dto.js';

const MAX_ADDRESSES = 20;
const ORDERS_PAGE_SIZE = 20;
const MONEY_DECIMALS = 2;
/** A Google-only account proves it is its owner by a sign-in this recent. */
const RECENT_SIGN_IN_MINUTES = 5;
const RECENT_SIGN_IN_MS = RECENT_SIGN_IN_MINUTES * MS_PER_MINUTE;
const TRANSACTION_TIMEOUT_MS = 10_000;
const TRANSACTION_OPTIONS = { timeout: TRANSACTION_TIMEOUT_MS } as const;
const DELETED_NAME = 'Deleted';
const DELETED_RECIPIENT = '[deleted]';

export type ConsentSource = 'account' | 'unsubscribe_link' | 'account_deleted';

const ADDRESS_INCLUDE = {
  wilaya: { select: { id: true, nameFr: true, nameAr: true } },
  commune: { select: { id: true, nameFr: true, nameAr: true } },
} satisfies Prisma.AccountAddressInclude;

type AddressRow = Prisma.AccountAddressGetPayload<{ include: typeof ADDRESS_INCLUDE }>;

const toAddress = (row: AddressRow): AccountAddressResponse => ({
  id: row.id,
  wilaya: row.wilaya,
  commune: row.commune,
  addressLine: row.addressLine,
  landmark: row.landmark,
  isDefault: row.isDefault,
});

/**
 * Everything a signed-in customer manages about their own account. Every
 * query is scoped by the caller's account id: another customer's address is
 * simply "not found".
 */
@Injectable()
export class CustomerAccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hasher: PasswordHasherService,
    private readonly sessions: CustomerSessionsService,
    private readonly email: EmailService,
    private readonly audit: AuditService,
  ) {}

  async updateProfile(accountId: string, input: UpdateCustomerProfileDto): Promise<CustomerProfileResponse> {
    const row = await this.prisma.customerAccount.update({
      where: { id: accountId },
      data: {
        ...(input.fullName === undefined ? {} : { fullName: input.fullName }),
        ...(input.phone === undefined ? {} : { phoneE164: input.phone }),
        ...(input.locale === undefined ? {} : { locale: input.locale }),
      },
      select: CUSTOMER_PROFILE_SELECT,
    });
    return toCustomerProfile(row);
  }

  /**
   * Welcome screen of a first Google sign-up: terms (and their version) and the
   * marketing choice, recorded in the consent history. Done once.
   */
  async completeOnboarding(accountId: string, input: OnboardingDto, meta: RequestMetadata): Promise<CustomerProfileResponse> {
    const row = await this.prisma.$transaction(async (tx) => {
      const account = await tx.customerAccount.findUniqueOrThrow({ where: { id: accountId }, select: CUSTOMER_PROFILE_SELECT });
      if (account.onboardingCompletedAt) return account;
      const now = new Date();
      await tx.accountConsent.createMany({
        data: [
          { customerAccountId: accountId, kind: 'terms', granted: true, policyVersion: input.termsVersion, source: 'google_signup' },
          { customerAccountId: accountId, kind: 'marketing_email', granted: input.marketingOptIn, source: 'google_signup' },
        ],
      });
      await this.audit.record(
        { actorId: null, actorType: 'customer', action: 'customer.onboarding_completed', entityType: 'customer_account', entityId: accountId, ipAddress: meta.ipAddress },
        tx,
      );
      return tx.customerAccount.update({
        where: { id: accountId },
        data: {
          termsVersion: input.termsVersion,
          termsAcceptedAt: now,
          marketingEmailOptIn: input.marketingOptIn,
          marketingOptInAt: input.marketingOptIn ? now : null,
          onboardingCompletedAt: now,
        },
        select: CUSTOMER_PROFILE_SELECT,
      });
    }, TRANSACTION_OPTIONS);
    return toCustomerProfile(row);
  }

  async listAddresses(accountId: string): Promise<AccountAddressResponse[]> {
    const rows = await this.prisma.accountAddress.findMany({
      where: { customerAccountId: accountId },
      include: ADDRESS_INCLUDE,
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map(toAddress);
  }

  async addAddress(accountId: string, input: AccountAddressDto): Promise<AccountAddressResponse> {
    await this.assertLocation(input.wilayaId, input.communeId ?? null);
    const row = await this.prisma.$transaction(async (tx) => {
      const count = await tx.accountAddress.count({ where: { customerAccountId: accountId } });
      if (count >= MAX_ADDRESSES) throw new BadRequestException(`At most ${MAX_ADDRESSES} addresses`);
      // The first address is the default one.
      const isDefault = input.isDefault === true || count === 0;
      if (isDefault) await this.clearDefault(tx, accountId);
      return tx.accountAddress.create({
        data: {
          customerAccountId: accountId,
          wilayaId: input.wilayaId,
          communeId: input.communeId ?? null,
          addressLine: input.addressLine ?? null,
          landmark: input.landmark ?? null,
          isDefault,
        },
        include: ADDRESS_INCLUDE,
      });
    }, TRANSACTION_OPTIONS);
    return toAddress(row);
  }

  async updateAddress(accountId: string, addressId: string, input: UpdateAccountAddressDto): Promise<AccountAddressResponse> {
    const current = await this.ownAddress(accountId, addressId);
    const wilayaId = input.wilayaId ?? current.wilayaId;
    const communeId = input.communeId === undefined ? current.communeId : input.communeId;
    await this.assertLocation(wilayaId, communeId);
    const row = await this.prisma.$transaction(async (tx) => {
      if (input.isDefault === true) await this.clearDefault(tx, accountId);
      return tx.accountAddress.update({
        where: { id: addressId },
        data: {
          wilayaId,
          communeId,
          ...(input.addressLine === undefined ? {} : { addressLine: input.addressLine }),
          ...(input.landmark === undefined ? {} : { landmark: input.landmark }),
          ...(input.isDefault === true ? { isDefault: true } : {}),
        },
        include: ADDRESS_INCLUDE,
      });
    }, TRANSACTION_OPTIONS);
    return toAddress(row);
  }

  async deleteAddress(accountId: string, addressId: string): Promise<void> {
    const address = await this.ownAddress(accountId, addressId);
    await this.prisma.$transaction(async (tx) => {
      await tx.accountAddress.delete({ where: { id: addressId } });
      if (!address.isDefault) return;
      // Keep a default when addresses remain: the most recent one.
      const next = await tx.accountAddress.findFirst({
        where: { customerAccountId: accountId },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      });
      if (next) await tx.accountAddress.update({ where: { id: next.id }, data: { isDefault: true } });
    }, TRANSACTION_OPTIONS);
  }

  /** Writes the consent history only when the choice actually changes. */
  async setMarketingConsent(accountId: string, granted: boolean, source: ConsentSource): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const account = await tx.customerAccount.findFirst({
        where: { id: accountId, deletedAt: null },
        select: { marketingEmailOptIn: true },
      });
      if (!account || account.marketingEmailOptIn === granted) return;
      await tx.customerAccount.update({
        where: { id: accountId },
        data: { marketingEmailOptIn: granted, marketingOptInAt: granted ? new Date() : null },
      });
      await tx.accountConsent.create({ data: { customerAccountId: accountId, kind: 'marketing_email', granted, source } });
    }, TRANSACTION_OPTIONS);
  }

  async listOrders(accountId: string, page: number): Promise<CustomerOrdersPage> {
    const where = { customerAccountId: accountId };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * ORDERS_PAGE_SIZE,
        take: ORDERS_PAGE_SIZE,
        select: { id: true, orderNumber: true, status: true, total: true, currency: true, createdAt: true },
      }),
      this.prisma.order.count({ where }),
    ]);
    return {
      items: rows.map((row) => ({
        ...row,
        total: row.total.toFixed(MONEY_DECIMALS),
        createdAt: row.createdAt.toISOString(),
      })),
      page,
      pageSize: ORDERS_PAGE_SIZE,
      total,
    };
  }

  /**
   * Anonymises the account (the row stays: orders keep pointing at it), ends
   * every session, removes addresses, pending links and the Google link, withdraws marketing
   * consent and blanks the address in queued e-mail. The address is free to
   * register again. A last notice goes to the old address.
   */
  async deleteAccount(customer: AuthenticatedCustomer, password: string | undefined, meta: RequestMetadata): Promise<void> {
    const account = await this.prisma.customerAccount.findUniqueOrThrow({
      where: { id: customer.id },
      select: { email: true, locale: true, passwordHash: true },
    });
    await this.assertOwnerPresent(customer, account.passwordHash, password);

    await this.prisma.$transaction(async (tx) => {
      await tx.customerAccount.update({
        where: { id: customer.id },
        data: {
          email: `deleted-${customer.id}`,
          fullName: DELETED_NAME,
          phoneE164: null,
          passwordHash: null,
          marketingEmailOptIn: false,
          marketingOptInAt: null,
          isActive: false,
          deletedAt: new Date(),
        },
      });
      await this.sessions.revokeAllForAccount(customer.id, { reason: 'deleted' }, tx);
      await tx.accountAddress.deleteMany({ where: { customerAccountId: customer.id } });
      await tx.accountToken.deleteMany({ where: { customerAccountId: customer.id } });
      // The Google account can then create a fresh customer account.
      await tx.customerIdentity.deleteMany({ where: { customerAccountId: customer.id } });
      await tx.accountConsent.create({
        data: { customerAccountId: customer.id, kind: 'marketing_email', granted: false, source: 'account_deleted' },
      });
      await tx.notificationMessage.updateMany({
        where: { recipient: account.email },
        data: { recipient: DELETED_RECIPIENT, renderedBody: '' },
      });
      await this.audit.record(
        {
          actorId: null,
          actorType: 'customer',
          action: 'customer.account_deleted',
          entityType: 'customer_account',
          entityId: customer.id,
          ipAddress: meta.ipAddress,
        },
        tx,
      );
    }, TRANSACTION_OPTIONS);
    await this.email.sendSecurityNotice({ email: account.email, locale: account.locale }, 'account_deleted');
  }

  /** The password, or for a Google-only account a sign-in within the last few minutes. */
  private async assertOwnerPresent(customer: AuthenticatedCustomer, passwordHash: string | null, password: string | undefined): Promise<void> {
    if (passwordHash) {
      if (password && (await this.hasher.verify(passwordHash, password))) return;
      throw new UnauthorizedException('The password is incorrect');
    }
    const session = await this.prisma.customerSession.findUniqueOrThrow({
      where: { id: customer.sessionId },
      select: { createdAt: true },
    });
    if (Date.now() - session.createdAt.getTime() > RECENT_SIGN_IN_MS) {
      throw new UnauthorizedException({ message: 'Sign in again to delete your account', code: 'recent_sign_in_required' });
    }
  }

  private async ownAddress(accountId: string, addressId: string) {
    const address = await this.prisma.accountAddress.findFirst({
      where: { id: addressId, customerAccountId: accountId },
      select: { id: true, wilayaId: true, communeId: true, isDefault: true },
    });
    if (!address) throw new NotFoundException('Address not found');
    return address;
  }

  private async assertLocation(wilayaId: number, communeId: number | null): Promise<void> {
    const wilaya = await this.prisma.wilaya.findUnique({ where: { id: wilayaId }, select: { id: true } });
    if (!wilaya) throw new BadRequestException('Unknown wilaya');
    if (communeId === null) return;
    const commune = await this.prisma.commune.findFirst({ where: { id: communeId, wilayaId }, select: { id: true } });
    if (!commune) throw new BadRequestException('The commune is not in this wilaya');
  }

  private async clearDefault(tx: Prisma.TransactionClient, accountId: string): Promise<void> {
    await tx.accountAddress.updateMany({ where: { customerAccountId: accountId, isDefault: true }, data: { isDefault: false } });
  }
}
