import { NextResponse, type NextRequest } from 'next/server';
import { FIRST_TOUCH_COOKIE, LAST_TOUCH_COOKIE, TOUCH_MAX_AGE_SECONDS, encodeTouch, touchFromRequest } from '@/features/attribution/touches';
import { hasSessionHint } from '@/features/auth/session/csrf';
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, type Locale } from '@/i18n/config';

const ADMIN_SEGMENT = 'admin';
const LOGIN_SEGMENT = 'login';
const NEXT_PARAM = 'next';

/** Primary subtags from Accept-Language, in the order the browser sent them ("fr-DZ;q=0.9" → "fr"). */
const preferredLanguages = (header: string | null): string[] =>
  (header ?? '')
    .split(',')
    .map((part) => part.split(';')[0]?.trim().toLowerCase().split('-')[0] ?? '')
    .filter(Boolean);

const pickLocale = (request: NextRequest): Locale => {
  const remembered = request.cookies.get(LOCALE_COOKIE)?.value;
  if (isLocale(remembered)) return remembered;
  return (
    preferredLanguages(request.headers.get('accept-language')).find(isLocale) ?? DEFAULT_LOCALE
  );
};

/**
 * 1. Every page lives under a locale segment; bare paths are redirected to
 *    the visitor's language (remembered choice, then Accept-Language).
 * 2. Optimistic back-office gate: without the CSRF cookie there can be no
 *    session, so skip straight to the sign-in page. This is a UX shortcut only:
 *    the admin client re-checks the session and the API enforces everything.
 * 3. Storefront pages note where the visitor came from (campaign parameters,
 *    external referrer): first touch once, last touch each time (task G1).
 */
export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  const [, first, second] = pathname.split('/');

  if (!isLocale(first)) {
    const url = request.nextUrl.clone();
    url.pathname = `/${pickLocale(request)}${pathname === '/' ? '' : pathname}`;
    return NextResponse.redirect(url);
  }

  const isAdmin = second === ADMIN_SEGMENT;
  const cookieNames = request.cookies.getAll().map((cookie) => cookie.name);
  if (isAdmin && !hasSessionHint(cookieNames)) {
    const url = request.nextUrl.clone();
    url.pathname = `/${first}/${LOGIN_SEGMENT}`;
    url.search = '';
    url.searchParams.set(NEXT_PARAM, `${pathname}${search}`);
    return NextResponse.redirect(url);
  }

  const response = NextResponse.next();
  if (!isAdmin && request.method === 'GET') rememberTouch(request, response);
  return response;
}

/** Readable by the checkout script (it sends them with the order); campaign data only, nothing personal. */
const rememberTouch = (request: NextRequest, response: NextResponse): void => {
  const hasFirstTouch = request.cookies.has(FIRST_TOUCH_COOKIE);
  const touch = touchFromRequest(request.nextUrl, request.headers.get('referer'), hasFirstTouch, new Date());
  if (!touch) return;
  const options = { path: '/', maxAge: TOUCH_MAX_AGE_SECONDS, sameSite: 'lax' as const, secure: request.nextUrl.protocol === 'https:', httpOnly: false };
  const value = encodeTouch(touch);
  response.cookies.set(LAST_TOUCH_COOKIE, value, options);
  if (!hasFirstTouch) response.cookies.set(FIRST_TOUCH_COOKIE, value, options);
};

export const config = {
  // Everything except API routes, Next internals and files with an extension (favicon.ico, images).
  matcher: ['/((?!api|_next|.*\\..*).*)'],
};
