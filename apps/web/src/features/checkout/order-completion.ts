import { CHECKOUT_NEXT_STEPS, type CheckoutNextStep } from '@nuvora/contracts';

/** How long this browser keeps an order's access token: long enough to follow delivery and a return. */
const ORDER_COOKIE_DAYS = 90;
const SECONDS_PER_DAY = 86_400;
export const ORDER_COOKIE_MAX_AGE_S = ORDER_COOKIE_DAYS * SECONDS_PER_DAY;

// An order number as the database makes it. Matches "NV-2026-000123"; rejects "NV-2026-", "../x" and "NV 2026".
// https://regex101.com/?flavor=javascript&regex=%5ENV-%5Cd%7B4%7D-%5Cd%7B6%2C12%7D%24&testString=NV-2026-000123%0ANV-2026-%0A..%2Fx%0ANV%202026
const ORDER_NUMBER = /^NV-\d{4}-\d{6,12}$/;

// An access token: base64url or hex, 16 to 256 characters. Matches "dGVzdC10b2tlbi0xMjM0NTY"; rejects "a b", "x;y" and "".
// https://regex101.com/?flavor=javascript&regex=%5E%5BA-Za-z0-9_-%5D%7B16%2C256%7D%24&testString=dGVzdC10b2tlbi0xMjM0NTY%0Aa%20b%0Ax%3By
const ACCESS_TOKEN = /^[A-Za-z0-9_-]{16,256}$/;

/** `nv_order_<number>` (spec §13): one httpOnly cookie per order this browser placed. */
export const orderCookieName = (orderNumber: string): string => `nv_order_${orderNumber}`;

export type OrderCompletion = { orderNumber: string; accessToken: string | null; nextStep: CheckoutNextStep; duplicate: boolean };

const isNextStep = (value: string): value is CheckoutNextStep => (CHECKOUT_NEXT_STEPS as readonly string[]).includes(value);

/** The fields the checkout posts after placing an order; null when anything is malformed. */
export const parseCompletion = (form: Pick<FormData, 'get'>): OrderCompletion | null => {
  const text = (name: string): string => {
    const value = form.get(name);
    return typeof value === 'string' ? value : '';
  };
  const orderNumber = text('orderNumber');
  const accessToken = text('accessToken');
  const nextStep = text('nextStep');
  if (!ORDER_NUMBER.test(orderNumber) || !isNextStep(nextStep)) return null;
  if (accessToken && !ACCESS_TOKEN.test(accessToken)) return null;
  return { orderNumber, accessToken: accessToken || null, nextStep, duplicate: text('duplicate') === 'true' };
};

/** The confirmation page of an order: what it says comes from the query, never the token. */
export const placedPath = (completion: OrderCompletion): string => {
  const query = new URLSearchParams({ next: completion.nextStep, ...(completion.duplicate ? { duplicate: '1' } : {}) });
  return `/checkout/placed/${encodeURIComponent(completion.orderNumber)}?${query.toString()}`;
};

/** Same-origin posts only: another site cannot plant order cookies in this browser. */
export const isSameOrigin = (originHeader: string | null, requestOrigin: string): boolean => originHeader === null || originHeader === requestOrigin;
