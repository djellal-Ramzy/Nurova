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
