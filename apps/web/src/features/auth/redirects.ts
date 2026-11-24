import { LOCALES, localizePath, type Locale } from '@/i18n/config';

export const NEXT_PARAM = 'next';

/**
 * Only back-office paths of this app are accepted as a post-login target,
 * so a crafted `?next=https://evil.example` or `//evil.example` cannot
 * turn the sign-in page into an open redirect.
 */
export const safeAdminTarget = (candidate: string | null, locale: Locale): string => {
  const fallback = localizePath(locale, '/admin');
  if (!candidate || candidate.startsWith('//') || candidate.includes('\\')) return fallback;
  const isAdminPath = LOCALES.some(
    (code) => candidate === `/${code}/admin` || candidate.startsWith(`/${code}/admin/`) || candidate.startsWith(`/${code}/admin?`),
  );
  return isAdminPath ? candidate : fallback;
};

export const loginPath = (locale: Locale, returnTo?: string): string => {
  const base = localizePath(locale, '/login');
  return returnTo ? `${base}?${NEXT_PARAM}=${encodeURIComponent(returnTo)}` : base;
};
