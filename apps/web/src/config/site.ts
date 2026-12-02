const DEFAULT_SITE_URL = 'http://localhost:3000';
const DEFAULT_API_URL = 'http://localhost:3001';

/** Empty env values are treated as "not configured" rather than as an empty string. */
const optional = (value: string | undefined): string | null => value?.trim() || null;

/**
 * Public, non-secret configuration. Every value here is shipped to the
 * browser, so nothing sensitive may ever be added.
 *
 * Support channels are deliberately read from the environment: the storefront
 * shows only the channels the store has really configured, never placeholders.
 */
export const siteConfig = {
  name: 'Nuvora',
  url: optional(process.env.NEXT_PUBLIC_SITE_URL) ?? DEFAULT_SITE_URL,
  apiUrl: optional(process.env.NEXT_PUBLIC_API_URL) ?? DEFAULT_API_URL,
  support: {
    email: optional(process.env.NEXT_PUBLIC_SUPPORT_EMAIL),
    phone: optional(process.env.NEXT_PUBLIC_SUPPORT_PHONE),
    address: optional(process.env.NEXT_PUBLIC_STORE_ADDRESS),
  },
} as const;

/** Every backend route lives under this prefix (see apps/api/src/app.setup.ts). */
export const API_PREFIX = '/api';
