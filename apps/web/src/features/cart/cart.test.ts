import type { CartLine, CartView } from '@nuvora/contracts';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { addToCart } from './cart-client';
import { canCheckout } from './checkout-gate';

const EMPTY: CartView = { lines: [], itemCount: 0, subtotal: '0.00', currency: 'DZD', hasIssues: false };
const QUANTITY = 2;
const HTTP_OK = 200;
const HTTP_CREATED = 201;

const line = (issue: CartLine['issue']): CartLine => ({
  id: 'line-1',
  variantId: 'variant-1',
  productSlug: 'chemise',
  title: 'قميص',
  contentLocale: 'ar',
  variantTitle: 'M',
  options: [],
  image: null,
  unitPrice: '2500.00',
  compareAtPrice: null,
  quantity: 1,
  lineTotal: '2500.00',
  issue,
  campaign: null,
});

describe('cart client', () => {
  afterEach(() => vi.unstubAllGlobals());

  test('sends the CSRF token from its cookie and the cart cookie with every change', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal('document', { cookie: 'theme=dark; nv_cart_csrf=token-123' });
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(EMPTY), { status: HTTP_CREATED, headers: { 'content-type': 'application/json' } });
    });

    await addToCart({ variantId: 'variant-1', quantity: QUANTITY }, 'fr');

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain('/api/cart/items?locale=fr');
    expect(new Headers(calls[0].init.headers).get('x-csrf-token')).toBe('token-123');
    expect(calls[0].init.credentials).toBe('include');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ variantId: 'variant-1', quantity: QUANTITY });
  });

  test('a first visit fetches the cart once to receive its token', async () => {
    const cookie = { value: '' };
    const calls: string[] = [];
    vi.stubGlobal('document', {
      get cookie() {
        return cookie.value;
      },
    });
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(url);
      // The GET hands out the token, as the API's Set-Cookie would.
      cookie.value = 'nv_cart_csrf=fresh';
      return new Response(JSON.stringify(EMPTY), { status: HTTP_OK, headers: { 'content-type': 'application/json' } });
    });
    await addToCart({ variantId: 'variant-1', quantity: 1 }, 'ar');
    expect(calls.map((url) => new URL(url).pathname)).toEqual(['/api/cart', '/api/cart/items']);
  });
});

describe('checkout', () => {
  test('is closed while the cart is empty or a line has an issue', () => {
    expect(canCheckout(EMPTY)).toBe(false);
    expect(canCheckout({ ...EMPTY, lines: [line(null)], itemCount: 1 })).toBe(true);
    expect(canCheckout({ ...EMPTY, lines: [line('unavailable')], hasIssues: true })).toBe(false);
    expect(canCheckout({ ...EMPTY, lines: [line(null), line('quantity_reduced')], itemCount: QUANTITY, hasIssues: true })).toBe(false);
  });
});
