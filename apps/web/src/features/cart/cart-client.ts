import { AUTH_CSRF_HEADER, type CartView } from '@nuvora/contracts';
import type { ContentLocale } from '@nuvora/validation';
import { parseCookies } from '@/features/auth/session/csrf';
import { customerAuthorizedRequest, customerSessionStore } from '@/features/customer-auth/session/customer-session-store';
import { httpRequest, type RequestOptions } from '@/services/api/http';

/** Readable cart CSRF cookie set by GET /api/cart (double submit on every change). */
const CART_CSRF_COOKIE = 'nv_cart_csrf';

export const readCartCsrf = (cookieHeader: string): string | null => parseCookies(cookieHeader).get(CART_CSRF_COOKIE) ?? null;

const currentCsrf = (): string | null => (typeof document === 'undefined' ? null : readCartCsrf(document.cookie));

/**
 * Cart calls carry the cart cookie; a signed-in customer's calls also carry
 * their access token, so the account cart is used.
 */
export const cartRequest = <T>(path: string, options: RequestOptions): Promise<T> => {
  const request = { ...options, withCredentials: true };
  return customerSessionStore.getSnapshot().status === 'authenticated' ? customerAuthorizedRequest<T>(path, request) : httpRequest<T>(path, request);
};

/** The cart as it is now (also hands the browser its CSRF token). */
export const getCart = (locale: ContentLocale): Promise<CartView> => cartRequest('/cart', { query: { locale } });

/** The cart CSRF header; a first visit fetches the cart once to receive the token. Checkout sends it too. */
export const cartCsrfHeaders = async (locale: ContentLocale): Promise<Record<string, string>> => {
  if (!currentCsrf()) await getCart(locale);
  const token = currentCsrf();
  return token ? { [AUTH_CSRF_HEADER]: token } : {};
};

/** Changes need the CSRF header. */
const change = async <T>(path: string, options: RequestOptions, locale: ContentLocale): Promise<T> => {
  const csrf = await cartCsrfHeaders(locale);
  return cartRequest<T>(path, { ...options, query: { locale }, headers: { ...(options.headers ?? {}), ...csrf } });
};

export const addToCart = (line: { variantId: string; quantity: number }, locale: ContentLocale): Promise<CartView> =>
  change('/cart/items', { method: 'POST', body: line }, locale);

export const setCartQuantity = (lineId: string, quantity: number, locale: ContentLocale): Promise<CartView> =>
  change(`/cart/items/${encodeURIComponent(lineId)}`, { method: 'PATCH', body: { quantity } }, locale);

export const removeCartLine = (lineId: string, locale: ContentLocale): Promise<CartView> =>
  change(`/cart/items/${encodeURIComponent(lineId)}`, { method: 'DELETE' }, locale);

/** After a customer session starts: the guest cart joins the account cart. */
export const claimCart = (locale: ContentLocale): Promise<CartView> => change('/cart/claim', { method: 'POST' }, locale);
