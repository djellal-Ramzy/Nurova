import { AUTH_CSRF_HEADER } from '@nuvora/contracts';

/** The API names the cookie with a `__Secure-` prefix when it is Secure (production). */
const CSRF_COOKIE_NAMES = ['__Secure-nv_csrf', 'nv_csrf'] as const;

/** Parses `a=1; b=2` into a map. Values are left URL-encoded except for decoding. */
export const parseCookies = (cookieHeader: string): ReadonlyMap<string, string> =>
  new Map(
    cookieHeader
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part): [string, string] => {
        const separator = part.indexOf('=');
        return separator < 0
          ? [part, '']
          : [part.slice(0, separator), decodeURIComponent(part.slice(separator + 1))];
      }),
  );

export const readCsrfToken = (cookieHeader: string): string | null => {
  const cookies = parseCookies(cookieHeader);
  const name = CSRF_COOKIE_NAMES.find((candidate) => cookies.get(candidate));
  return name ? (cookies.get(name) ?? null) : null;
};

/** Double-submit header for POST /auth/refresh and /auth/logout. Empty when no cookie exists. */
export const csrfHeaders = (): Record<string, string> => {
  const token = typeof document === 'undefined' ? null : readCsrfToken(document.cookie);
  return token ? { [AUTH_CSRF_HEADER]: token } : {};
};

/** Optimistic signal used by the proxy: a CSRF cookie exists only while a session cookie does. */
export const hasSessionHint = (cookieNames: Iterable<string>): boolean =>
  [...cookieNames].some((name) => (CSRF_COOKIE_NAMES as readonly string[]).includes(name));
