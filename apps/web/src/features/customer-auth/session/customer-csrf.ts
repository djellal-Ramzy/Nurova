import { AUTH_CSRF_HEADER } from '@nuvora/contracts';
import { parseCookies } from '@/features/auth/session/csrf';

/** Customer CSRF cookie; `__Secure-` prefixed when Secure (production). Never the staff `nv_csrf`. */
const CUSTOMER_CSRF_COOKIE_NAMES = ['__Secure-nv_ccsrf', 'nv_ccsrf'] as const;

export const readCustomerCsrfToken = (cookieHeader: string): string | null => {
  const cookies = parseCookies(cookieHeader);
  const name = CUSTOMER_CSRF_COOKIE_NAMES.find((candidate) => cookies.get(candidate));
  return name ? (cookies.get(name) ?? null) : null;
};

/** Double-submit header for the customer refresh and logout. Empty when no cookie exists. */
export const customerCsrfHeaders = (): Record<string, string> => {
  const token = typeof document === 'undefined' ? null : readCustomerCsrfToken(document.cookie);
  return token ? { [AUTH_CSRF_HEADER]: token } : {};
};
