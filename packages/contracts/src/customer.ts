/** Storefront customer account, as the API exposes it to its owner. */
export type CustomerProfileResponse = {
  id: string;
  email: string;
  fullName: string;
  /** Unverified; used to prefill the order form only. */
  phone: string | null;
  locale: CustomerLocale;
  emailVerified: boolean;
  /** False for an account created with Google until a password is set. */
  hasPassword: boolean;
  marketingEmailOptIn: boolean;
  /** False until a first Google sign-up completed the welcome screen. */
  onboardingComplete: boolean;
  createdAt: string;
};

export const CUSTOMER_LOCALES = ['ar', 'fr', 'en'] as const;
export type CustomerLocale = (typeof CUSTOMER_LOCALES)[number];

/** Version of the terms and privacy policy a sign-up accepts. Bump it when they change. */
export const TERMS_VERSION = '2026-11-25';

export type RegisterCustomerRequest = {
  email: string;
  password: string;
  fullName: string;
  /** Optional; Algerian number, stored as +213…. */
  phone?: string;
  locale: CustomerLocale;
  marketingOptIn: boolean;
  acceptTerms: true;
  termsVersion: string;
};

/** Same body whatever happened, so the answer never reveals whether an address has an account. */
export type CheckYourEmailResponse = { status: 'check_your_email' };

/** Body of a customer sign-in, verification or refresh; the refresh token travels only in a cookie. */
export type CustomerAccessTokenResponse = {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  customer: CustomerProfileResponse;
};

export type UpdateCustomerProfileRequest = {
  fullName?: string;
  phone?: string | null;
  locale?: CustomerLocale;
};

export type AccountAddressRequest = {
  wilayaId: number;
  communeId?: number | null;
  addressLine?: string | null;
  landmark?: string | null;
  isDefault?: boolean;
};

export type AccountAddressResponse = {
  id: string;
  wilaya: { id: number; nameFr: string; nameAr: string };
  commune: { id: number; nameFr: string; nameAr: string } | null;
  addressLine: string | null;
  landmark: string | null;
  isDefault: boolean;
};

export type CustomerOrderSummary = {
  id: string;
  orderNumber: string;
  status: string;
  /** Decimal as a string ("4500.00"): never a float. */
  total: string;
  currency: string;
  createdAt: string;
};

export type CustomerOrdersPage = {
  items: CustomerOrderSummary[];
  page: number;
  pageSize: number;
  total: number;
};

/** A customer account as staff see it in the back office. */
export type CustomerAccountSummary = {
  id: string;
  email: string;
  fullName: string;
  emailVerified: boolean;
  isActive: boolean;
  marketingEmailOptIn: boolean;
  hasGoogle: boolean;
  createdAt: string;
  lastLoginAt: string | null;
};

export type CustomerAccountDetail = CustomerAccountSummary & {
  phone: string | null;
  locale: string;
  hasPassword: boolean;
  activeSessions: number;
};

export type CustomerAccountsPage = {
  items: CustomerAccountSummary[];
  page: number;
  pageSize: number;
  total: number;
};

/** Address forms: a wilaya and its communes, names in French and Arabic. */
export type WilayaOption = { id: number; code: string; nameFr: string; nameAr: string };
export type CommuneOption = { id: number; nameFr: string; nameAr: string };
