import { COUPON_STATUSES, PLACE_DISCOUNT_REASONS, type CheckoutQuote, type DeliveryOption, type DeliveryOptionsResponse, type PlaceOrderRequest } from '@nuvora/contracts';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { directionOf, LOCALES } from '@/i18n/config';
import { getDictionary } from '@/i18n/dictionaries';
import { ApiError, parseApiError } from '@/services/api/api-error';
import { placeOrder } from './checkout-client';
import {
  checkoutFailureOf,
  couponMessage,
  discountLostMessage,
  orderBodyOf,
  createCheckoutSchema,
  EMPTY_CHECKOUT,
  modesOf,
  outOfStockMessage,
  parseBuyNow,
  providersFor,
  shippingChoiceOf,
  withCommune,
  withWilaya,
  type CheckoutValues,
  type SummaryItem,
} from './model';
import { orderCookieName, parseCompletion, placedPath } from './order-completion';

const CONFLICT = 409;
const BAD_REQUEST = 400;
const CREATED = 201;
const QUANTITY = 3;
const WILAYA_ID = 16;
const COMMUNE_ID = 1601;
const PARCEL_GRAMS = 1000;

// Any Arabic-script character. Matches "طلبك"; rejects "Order" and "× {count}".
// https://regex101.com/?flavor=javascript&regex=%5B%5Cu0600-%5Cu06FF%5D&testString=%D8%B7%D9%84%D8%A8%D9%83%0AOrder%0A%C3%97%20%7Bcount%7D
const ARABIC_LETTER = /[؀-ۿ]/;
// A text that is only a placeholder and signs. Matches "× {count}"; rejects "Total {count}" and "طلب".
// https://regex101.com/?flavor=javascript&regex=%5E%5B%C3%97%5Cs%7B%7Da-z%5D%2B%24&testString=%C3%97%20%7Bcount%7D%0ATotal%20%7Bcount%7D
const PLACEHOLDER_ONLY = /^[×\s{}a-z]+$/;

const option = (overrides: Partial<DeliveryOption>): DeliveryOption => ({
  connectionId: 'conn-yalidine',
  provider: { code: 'yalidine', name: 'Yalidine' },
  deliveryMode: 'home',
  fee: '600.00',
  freeShipping: false,
  freeShippingMin: null,
  stopDesks: [],
  ...overrides,
});

const response = (customerSelectsProvider: boolean, options: DeliveryOption[]): DeliveryOptionsResponse => ({
  destination: { wilayaId: WILAYA_ID, communeId: COMMUNE_ID },
  weightGrams: PARCEL_GRAMS,
  weightSource: 'default',
  customerSelectsProvider,
  available: options.length > 0,
  options,
});

const filled: CheckoutValues = {
  ...EMPTY_CHECKOUT,
  fullName: 'Amina Benali',
  phone: '0555 12 34 56',
  wilayaId: '16',
  communeId: '1601',
  deliveryMode: 'stop_desk',
  connectionId: 'conn-zr',
  stopDeskId: 'desk-1',
};

describe('checkout form', () => {
  test.each(LOCALES)('phone errors in %s: required, then not Algerian', (locale) => {
    const t = getDictionary(locale);
    const schema = createCheckoutSchema(t);
    const issueFor = (phone: string): string | undefined => schema.safeParse({ ...filled, phone }).error?.issues.find((issue) => issue.path[0] === 'phone')?.message;

    expect(issueFor('')).toBe(t.validation.required);
    expect(issueFor('0155 12 34 56')).toBe(t.validation.algerianPhone);
    expect(issueFor('+213 555 12 34 56')).toBeUndefined();
    expect(schema.parse(filled).phone).toBe('+213555123456');
  });

  test('commune resets on wilaya change, and delivery choices with it', () => {
    expect(withWilaya(filled, '31')).toMatchObject({ wilayaId: '31', communeId: '', deliveryMode: '', connectionId: '', stopDeskId: '', fullName: 'Amina Benali' });
    expect(withCommune(filled, '1602')).toMatchObject({ wilayaId: '16', communeId: '1602', deliveryMode: '', stopDeskId: '' });
  });

  test('provider list only when enabled', () => {
    const options = [option({}), option({ connectionId: 'conn-zr', provider: { code: 'zr', name: 'ZR Express' } }), option({ deliveryMode: 'stop_desk', stopDesks: [{ id: 'desk-1', name: 'Bab Ezzouar', address: null, communeId: COMMUNE_ID }] })];

    expect(providersFor(response(true, options), 'home').map((choice) => choice.provider.name)).toEqual(['Yalidine', 'ZR Express']);
    expect(providersFor(response(false, options), 'home')).toEqual([]);
    expect(modesOf(response(false, options))).toEqual(['home', 'stop_desk']);
    expect(modesOf(response(false, []))).toEqual([]);
    // The store routes: the choice names no carrier.
    expect(shippingChoiceOf(response(false, options), { ...filled, deliveryMode: 'home', connectionId: '' })).toEqual({ deliveryMode: 'home' });
    expect(shippingChoiceOf(response(true, options), { ...filled, deliveryMode: 'home', connectionId: 'conn-zr' })).toEqual({ deliveryMode: 'home', connectionId: 'conn-zr' });
  });

  test('a stop desk choice is incomplete until a desk is picked', () => {
    const desks = response(false, [option({ deliveryMode: 'stop_desk', stopDesks: [{ id: 'desk-1', name: 'Bab Ezzouar', address: null, communeId: COMMUNE_ID }] })]);
    expect(shippingChoiceOf(desks, { ...filled, stopDeskId: '' })).toBeNull();
    expect(shippingChoiceOf(desks, filled)).toEqual({ deliveryMode: 'stop_desk', stopDeskId: 'desk-1' });
  });

  test('Buy Now reads product, variant and quantity; anything odd checks out the cart', () => {
    expect(parseBuyNow({ product: 'chemise', variant: 'v-1', qty: String(QUANTITY) })).toEqual({ productSlug: 'chemise', variantId: 'v-1', quantity: QUANTITY });
    expect(parseBuyNow({ product: 'chemise', variant: 'v-1' })).toEqual({ productSlug: 'chemise', variantId: 'v-1', quantity: 1 });
    expect(parseBuyNow({ product: 'chemise', variant: 'v-1', qty: '0' })).toBeNull();
    expect(parseBuyNow({ product: 'chemise' })).toBeNull();
  });
});

describe('checkout errors', () => {
  const t = getDictionary('fr');
  const items: SummaryItem[] = [{ variantId: 'v-1', title: 'Chemise en lin', detail: null, contentLocale: 'fr' }];

  test('price_changed flow: the new total is read and a fresh quote is needed', () => {
    const error = parseApiError(CONFLICT, { message: 'Prices changed', code: 'price_changed', quote: { total: '3700.00', lines: [] } });
    expect(error).toBeInstanceOf(ApiError);
    expect(checkoutFailureOf(error)).toEqual({ kind: 'price_changed', total: '3700.00', reason: null });
  });

  test('out_of_stock names the line', () => {
    const failure = checkoutFailureOf(parseApiError(CONFLICT, { code: 'out_of_stock', variantId: 'v-1' }));
    expect(failure).toEqual({ kind: 'out_of_stock', variantId: 'v-1' });
    expect(outOfStockMessage(t.checkout, items, 'v-1')).toContain('Chemise en lin');
    expect(outOfStockMessage(t.checkout, items, 'v-unknown')).toBe(t.checkout.errors.codes.out_of_stock);
  });

  test('field refusals and checkout codes are told apart from the rest', () => {
    expect(checkoutFailureOf(parseApiError(BAD_REQUEST, { code: 'invalid_order', fields: { phone: 'Enter an Algerian phone number' } }))).toEqual({ kind: 'fields', fields: { phone: 'Enter an Algerian phone number' } });
    expect(checkoutFailureOf(parseApiError(CONFLICT, { code: 'quote_expired' }))).toEqual({ kind: 'code', code: 'quote_expired' });
    expect(checkoutFailureOf(parseApiError(BAD_REQUEST, { code: 'invalid_request' })).kind).toBe('other');
  });
});

describe('placing an order', () => {
  afterEach(() => vi.unstubAllGlobals());

  test('sends the Idempotency-Key, the cart CSRF header and the cart cookie', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal('document', { cookie: 'nv_cart_csrf=token-123' });
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ orderNumber: 'NV-2026-000001' }), { status: CREATED, headers: { 'content-type': 'application/json' } });
    });
    const body: PlaceOrderRequest = {
      source: { type: 'cart' },
      locale: 'ar',
      customer: { fullName: 'Amina Benali', phone: '+213555123456' },
      destination: { wilayaId: WILAYA_ID, communeId: COMMUNE_ID },
      shipping: { deliveryMode: 'home' },
      expectedTotal: '3100.00',
      quoteToken: 'quote-token',
      website: '',
    };

    await placeOrder(body, 'key-1');

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain('/api/checkout/orders');
    expect(calls[0].init.credentials).toBe('include');
    expect(calls[0].init.headers).toMatchObject({ 'Idempotency-Key': 'key-1', 'x-csrf-token': 'token-123' });
  });

  test('the completion keeps the token for the cookie only, never for the URL', () => {
    const form = new FormData();
    form.set('orderNumber', 'NV-2026-000123');
    form.set('accessToken', 'dGVzdC10b2tlbi0xMjM0NTY');
    form.set('nextStep', 'await_call');
    form.set('duplicate', 'false');
    const completion = parseCompletion(form);

    expect(completion).toEqual({ orderNumber: 'NV-2026-000123', accessToken: 'dGVzdC10b2tlbi0xMjM0NTY', nextStep: 'await_call', duplicate: false });
    expect(orderCookieName('NV-2026-000123')).toBe('nv_order_NV-2026-000123');
    expect(completion ? placedPath(completion) : '').toBe('/checkout/placed/NV-2026-000123?next=await_call');

    form.set('orderNumber', '../admin');
    expect(parseCompletion(form)).toBeNull();
  });
});

describe('RTL', () => {
  test('Arabic checkout reads right to left and every text is translated', () => {
    expect(directionOf('ar')).toBe('rtl');
    expect(directionOf('fr')).toBe('ltr');
    const leaves = (value: unknown): string[] => (typeof value === 'string' ? [value] : Object.values(value as Record<string, unknown>).flatMap(leaves));
    const english = leaves(getDictionary('en').checkout);
    const arabic = leaves(getDictionary('ar').checkout);
    expect(arabic).toHaveLength(english.length);
    // Every Arabic text is written in Arabic script (placeholders and "× {count}" aside).
    const untranslated = arabic.filter((text) => !ARABIC_LETTER.test(text) && !PLACEHOLDER_ONLY.test(text));
    expect(untranslated).toEqual([]);
  });
});

describe('discount codes', () => {
  const copy = getDictionary('en').checkout;
  const quote = { total: '4500.00', quoteToken: 'token' } as CheckoutQuote;

  test('message per coupon status', () => {
    const messages = COUPON_STATUSES.map((status) => couponMessage(copy, 'en', { code: 'AMINA10', status, missingAmount: status === 'min_subtotal' ? '800.00' : null }));
    expect(new Set(messages.map((message) => message.text)).size).toBe(COUPON_STATUSES.length);
    expect(messages.map((message) => message.tone)).toEqual(['success', 'info', 'error', 'error', 'error', 'error', 'info']);
    expect(messages[0].text).toContain('AMINA10');
    expect(messages.at(-1)?.text).toMatch(/800/);
  });

  test('409 reason maps to message and re-quote', () => {
    const error = parseApiError(CONFLICT, { code: 'price_changed', reason: 'first_order_only', quote: { total: '5000.00' } });
    const failure = checkoutFailureOf(error);
    expect(failure).toEqual({ kind: 'price_changed', total: '5000.00', reason: 'first_order_only' });
    const texts = PLACE_DISCOUNT_REASONS.map((reason) => discountLostMessage(copy, reason));
    expect(texts.every((text) => text !== copy.errors.priceChanged)).toBe(true);
    expect(discountLostMessage(copy, null)).toBe(copy.errors.priceChanged);
    expect(checkoutFailureOf(parseApiError(CONFLICT, { code: 'price_changed', reason: 'made_up' }))).toMatchObject({ reason: null });
  });

  test('expectedTotal sent when a code is present', () => {
    const base = { source: { type: 'cart' as const }, locale: 'ar' as const, customer: { fullName: 'Amina Benali', phone: '0555123456' }, destination: { wilayaId: WILAYA_ID, communeId: COMMUNE_ID }, shipping: { deliveryMode: 'home' as const }, quote };
    const withCode = orderBodyOf({ ...base, couponCode: 'AMINA10' });
    expect(withCode).toMatchObject({ couponCode: 'AMINA10', expectedTotal: '4500.00', quoteToken: 'token' });
    const without = orderBodyOf({ ...base, couponCode: '' });
    expect(without).not.toHaveProperty('couponCode');
    expect(without.expectedTotal).toBe('4500.00');
  });
});
