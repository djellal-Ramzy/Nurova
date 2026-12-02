import { NextResponse, type NextRequest } from 'next/server';
import { isSameOrigin, ORDER_COOKIE_MAX_AGE_S, orderCookieName, parseCompletion, placedPath } from '@/features/checkout/order-completion';
import { isLocale, localizePath, DEFAULT_LOCALE } from '@/i18n/config';

const SEE_OTHER = 303;
const FORBIDDEN = 403;

/**
 * After an order is placed, the checkout posts its number and access token
 * here: the token goes into an httpOnly cookie `nv_order_<number>` (never a
 * URL, never readable by scripts) and the browser is sent to the
 * confirmation page.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ lang: string }> }): Promise<Response> {
  const { lang } = await context.params;
  const locale = isLocale(lang) ? lang : DEFAULT_LOCALE;
  if (!isSameOrigin(request.headers.get('origin'), request.nextUrl.origin)) return new Response(null, { status: FORBIDDEN });

  const completion = parseCompletion(await request.formData());
  if (!completion) return NextResponse.redirect(new URL(localizePath(locale, '/checkout'), request.nextUrl.origin), SEE_OTHER);

  const response = NextResponse.redirect(new URL(localizePath(locale, placedPath(completion)), request.nextUrl.origin), SEE_OTHER);
  if (completion.accessToken) {
    response.cookies.set(orderCookieName(completion.orderNumber), completion.accessToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: request.nextUrl.protocol === 'https:',
      path: '/',
      maxAge: ORDER_COOKIE_MAX_AGE_S,
    });
  }
  return response;
}
