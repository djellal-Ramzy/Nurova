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
