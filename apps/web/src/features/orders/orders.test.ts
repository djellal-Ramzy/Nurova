import { ORDER_STATUSES, SHIPMENT_STATUSES, type OrderPublicView } from '@nuvora/contracts';
import { describe, expect, test, vi } from 'vitest';
import { LOCALES } from '@/i18n/config';
import { getDictionary } from '@/i18n/dictionaries';
import { parseApiError } from '@/services/api/api-error';
import { canShowCancel, isTooLateToCancel, orderStatusLabel, resolveGuestOrder, shipmentStatusLabel, trackFailureOf, trackPath } from './model';

const NOT_FOUND = 404;
const CONFLICT = 409;
const TOO_MANY = 429;

// Any Arabic-script character. Matches "مؤكَّد"; rejects "Confirmed".
// https://regex101.com/?flavor=javascript&regex=%5B%5Cu0600-%5Cu06FF%5D&testString=%D9%85%D8%A4%D9%83%D9%8E%D9%91%D8%AF%0AConfirmed
const ARABIC_LETTER = /[؀-ۿ]/;

const view = (overrides: Partial<OrderPublicView> = {}): OrderPublicView => ({
  orderNumber: 'NV-2026-000123',
  status: 'awaiting_confirmation',
  createdAt: '2026-11-28T10:00:00.000Z',
  locale: 'ar',
  items: [],
  currency: 'DZD',
  subtotal: '2500.00',
  discountTotal: '0.00',
  discounts: [],
  shippingFee: '600.00',
  total: '3100.00',
  codAmount: '3100.00',
  paymentMethod: 'cod',
  delivery: { mode: 'home', providerName: null, stopDesk: null, fullName: 'Amina Benali', phone: '+213555123456', phoneAlt: null, wilayaName: 'Alger', communeName: null, addressLine: null },
  note: null,
  timeline: [{ status: 'awaiting_confirmation', at: '2026-11-28T10:00:00.000Z' }],
  canCancel: true,
  ...overrides,
});

describe('guest order page', () => {
  test('no cookie asks for phone, without calling the API', async () => {
    const fetchOrder = vi.fn();
    expect(await resolveGuestOrder(undefined, fetchOrder)).toEqual({ kind: 'ask_phone' });
    expect(fetchOrder).not.toHaveBeenCalled();
  });

  test('a cookie the API does not accept also asks for phone; a good one shows the order', async () => {
    expect(await resolveGuestOrder('stale-token', async () => null)).toEqual({ kind: 'ask_phone' });
    const order = view();
    expect(await resolveGuestOrder('good-token', async (token) => (token === 'good-token' ? order : null))).toEqual({ kind: 'order', view: order });
  });

  test('the phone prompt leads to tracking with the order number filled in', () => {
    expect(trackPath('NV-2026-000123')).toBe('/track-order?order=NV-2026-000123');
    expect(trackPath()).toBe('/track-order');
  });
});

describe('cancel', () => {
  test('cancel only when allowed', () => {
    expect(canShowCancel(view())).toBe(true);
    expect(canShowCancel(view({ status: 'confirmed', canCancel: true }))).toBe(true);
    expect(canShowCancel(view({ status: 'confirmed', canCancel: false }))).toBe(false);
    expect(canShowCancel(view({ status: 'preparing', canCancel: false }))).toBe(false);
    expect(canShowCancel(view({ status: 'cancelled', canCancel: true }))).toBe(false);
  });

  test('a 409 means the order moved on: too late to cancel', () => {
    expect(isTooLateToCancel(parseApiError(CONFLICT, { code: 'transition_not_allowed' }))).toBe(true);
    expect(isTooLateToCancel(parseApiError(NOT_FOUND, { code: 'order_not_found' }))).toBe(false);
  });
});

describe('tracking', () => {
  test('one message for no match, another for too many attempts', () => {
    expect(trackFailureOf(parseApiError(NOT_FOUND, { code: 'order_not_found' }))).toBe('not_found');
    expect(trackFailureOf(parseApiError(TOO_MANY, { code: 'too_many_lookups' }))).toBe('too_many');
    expect(trackFailureOf(new Error('boom'))).toBe('other');
  });
});

describe('timeline labels per locale', () => {
  test.each(LOCALES)('every order and shipment status has a label in %s', (locale) => {
    const copy = getDictionary(locale).orderPage;
    ORDER_STATUSES.forEach((status) => expect(orderStatusLabel(copy, status).trim()).not.toBe(''));
    SHIPMENT_STATUSES.forEach((status) => expect(shipmentStatusLabel(copy, status).trim()).not.toBe(''));
  });

  test('labels are translated: Arabic in Arabic script, French and English differ', () => {
    const [ar, fr, en] = (['ar', 'fr', 'en'] as const).map((locale) => getDictionary(locale).orderPage);
    ORDER_STATUSES.forEach((status) => {
      expect(orderStatusLabel(ar, status)).toMatch(ARABIC_LETTER);
      expect(orderStatusLabel(fr, status)).not.toBe(orderStatusLabel(en, status));
    });
    SHIPMENT_STATUSES.forEach((status) => expect(shipmentStatusLabel(ar, status)).toMatch(ARABIC_LETTER));
  });
});
