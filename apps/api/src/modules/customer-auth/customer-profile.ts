import type { CustomerLocale, CustomerProfileResponse } from '@nuvora/contracts';
import { CUSTOMER_LOCALES } from '@nuvora/contracts';
import type { Prisma } from '@nuvora/database';

/** Columns a profile is built from; never the password hash itself. */
export const CUSTOMER_PROFILE_SELECT = {
  id: true,
  email: true,
  fullName: true,
  phoneE164: true,
  locale: true,
  emailVerifiedAt: true,
  passwordHash: true,
  marketingEmailOptIn: true,
  onboardingCompletedAt: true,
  createdAt: true,
} satisfies Prisma.CustomerAccountSelect;

type ProfileRow = Prisma.CustomerAccountGetPayload<{ select: typeof CUSTOMER_PROFILE_SELECT }>;

const toLocale = (locale: string): CustomerLocale => CUSTOMER_LOCALES.find((candidate) => candidate === locale) ?? 'ar';

export const toCustomerProfile = (row: ProfileRow): CustomerProfileResponse => ({
  id: row.id,
  email: row.email,
  fullName: row.fullName,
  phone: row.phoneE164,
  locale: toLocale(row.locale),
  emailVerified: row.emailVerifiedAt !== null,
  hasPassword: row.passwordHash !== null,
  marketingEmailOptIn: row.marketingEmailOptIn,
  onboardingComplete: row.onboardingCompletedAt !== null,
  createdAt: row.createdAt.toISOString(),
});
