import {
  CHECKOUT_ERROR_CODES,
  PLACE_DISCOUNT_REASONS,
  type CheckoutCoupon,
  type CheckoutErrorCode,
  type CheckoutQuote,
  type ContentLocaleKey,
  type PlaceDiscountReason,
  type PlaceOrderRequest,
  type CheckoutShippingChoice,
  type CheckoutSourceInput,
  type DeliveryMode,
  type DeliveryOption,
  type DeliveryOptionsResponse,
} from '@nuvora/contracts';
import { z } from 'zod';
import { algerianPhone } from '@/features/customer-auth/schemas';
import type { Dictionary } from '@/i18n/dictionaries';
import type { Locale } from '@/i18n/config';
import { fill, formatPrice } from '@/i18n/format';
import { ApiError } from '@/services/api/api-error';

/** Same limits as the API's order creation. */
const NAME_MIN_LENGTH = 3;
const NAME_MAX_LENGTH = 100;
const ADDRESS_MAX_LENGTH = 200;
const NOTE_MAX_LENGTH = 500;
const MAX_BUY_NOW_QUANTITY = 20;

/** The server refuses a quote token younger than 3 s (anti-bot); waiting a little longer absorbs clock and network jitter. */
export const QUOTE_MIN_AGE_MS = 3_500;

export const createCheckoutSchema = (t: Dictionary) => {
  const copy = t.checkout;
  const lengthMessage = fill(t.validation.nameTooLong, { max: NAME_MAX_LENGTH });
  return z.object({
    fullName: z.string().trim().min(NAME_MIN_LENGTH, fill(t.validation.nameTooShort, { min: NAME_MIN_LENGTH })).max(NAME_MAX_LENGTH, lengthMessage),
    phone: algerianPhone(t).refine((value) => value.length > 0, t.validation.required),
    phoneAlt: algerianPhone(t),
    wilayaId: z.string().min(1, copy.errors.chooseWilaya),
    communeId: z.string().min(1, copy.errors.chooseCommune),
    addressLine: z.string().trim().max(ADDRESS_MAX_LENGTH, fill(t.validation.nameTooLong, { max: ADDRESS_MAX_LENGTH })),
    deliveryMode: z.string().min(1, copy.errors.chooseMode),
    connectionId: z.string(),
    stopDeskId: z.string(),
    note: z.string().trim().max(NOTE_MAX_LENGTH, fill(t.validation.nameTooLong, { max: NOTE_MAX_LENGTH })),
    /** Honeypot: hidden from people. */
    website: z.string(),
  });
};

export type CheckoutValues = z.input<ReturnType<typeof createCheckoutSchema>>;

export const EMPTY_CHECKOUT: CheckoutValues = {
  fullName: '',
  phone: '',
  phoneAlt: '',
  wilayaId: '',
  communeId: '',
  addressLine: '',
  deliveryMode: '',
  connectionId: '',
  stopDeskId: '',
  note: '',
  website: '',
};

/** A new wilaya invalidates the commune and every delivery choice made for the old one. */
export const withWilaya = (values: CheckoutValues, wilayaId: string): CheckoutValues => ({
  ...values,
  wilayaId,
  communeId: '',
  deliveryMode: '',
  connectionId: '',
  stopDeskId: '',
});

/** A new commune keeps the wilaya but changes what is deliverable. */
export const withCommune = (values: CheckoutValues, communeId: string): CheckoutValues => ({
  ...values,
  communeId,
  deliveryMode: '',
  connectionId: '',
  stopDeskId: '',
});

/** Home and/or stop desk, in that order, as offered for this address. */
export const modesOf = (response: DeliveryOptionsResponse | null): DeliveryMode[] => {
  if (!response?.available) return [];
  const offered = new Set(response.options.map((option) => option.deliveryMode));
  return (['home', 'stop_desk'] as const).filter((mode) => offered.has(mode));
};

/** The carriers to choose from: only when the store lets the customer choose; otherwise the store routes. */
export const providersFor = (response: DeliveryOptionsResponse | null, mode: string): DeliveryOption[] =>
  response?.customerSelectsProvider ? response.options.filter((option) => option.deliveryMode === mode) : [];

/** The option the choice points to: the chosen carrier, or the store's single routed option for the mode. */
export const optionFor = (response: DeliveryOptionsResponse | null, values: Pick<CheckoutValues, 'deliveryMode' | 'connectionId'>): DeliveryOption | null => {
  const forMode = response?.options.filter((option) => option.deliveryMode === values.deliveryMode) ?? [];
  if (response?.customerSelectsProvider) return forMode.find((option) => option.connectionId === values.connectionId) ?? null;
  return forMode[0] ?? null;
};

/** The shipping choice to quote and order, or null while it is incomplete. */
export const shippingChoiceOf = (response: DeliveryOptionsResponse | null, values: CheckoutValues): CheckoutShippingChoice | null => {
  const option = optionFor(response, values);
  if (!option) return null;
  if (option.deliveryMode === 'stop_desk' && !option.stopDesks.some((desk) => desk.id === values.stopDeskId)) return null;
  return {
    deliveryMode: option.deliveryMode,
    ...(response?.customerSelectsProvider ? { connectionId: option.connectionId } : {}),
    ...(option.deliveryMode === 'stop_desk' ? { stopDeskId: values.stopDeskId } : {}),
  };
};

/** Buy Now arrives as ?product=<slug>&variant=<id>&qty=<n>; anything else checks out the cart. */
export type BuyNow = { productSlug: string; variantId: string; quantity: number };

export const parseBuyNow = (params: Readonly<Record<string, string | string[] | undefined>>): BuyNow | null => {
  const single = (value: string | string[] | undefined): string => (typeof value === 'string' ? value : '');
  const productSlug = single(params.product);
  const variantId = single(params.variant);
  const quantity = Number(single(params.qty) || '1');
  if (!productSlug || !variantId || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_BUY_NOW_QUANTITY) return null;
  return { productSlug, variantId, quantity };
};

export const sourceOf = (buyNow: BuyNow | null): CheckoutSourceInput =>
  buyNow ? { type: 'items', items: [{ variantId: buyNow.variantId, quantity: buyNow.quantity }] } : { type: 'cart' };

export const buyNowPath = (buyNow: BuyNow): string =>
  `/checkout?${new URLSearchParams({ product: buyNow.productSlug, variant: buyNow.variantId, qty: String(buyNow.quantity) }).toString()}`;

/** A line of the order summary, named for the customer. */
export type SummaryItem = { variantId: string; title: string; detail: string | null; contentLocale: string };

/** What a failed checkout call means for the screen. */
export type CheckoutFailure =
  /** The server's new total; the screen asks for a fresh quote (with a new token) before the next attempt. */
  | { kind: 'price_changed'; total: string | null; reason: PlaceDiscountReason | null }
  | { kind: 'out_of_stock'; variantId: string | null }
  | { kind: 'fields'; fields: Record<string, string> }
  | { kind: 'code'; code: CheckoutErrorCode }
  | { kind: 'other'; error: unknown };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const isCheckoutCode = (value: unknown): value is CheckoutErrorCode =>
  typeof value === 'string' && (CHECKOUT_ERROR_CODES as readonly string[]).includes(value);

/** Why a discount the customer saw was lost (409 price_changed); anything unknown reads as a plain price change. */
const reasonOf = (value: unknown): PlaceDiscountReason | null => PLACE_DISCOUNT_REASONS.find((reason) => reason === value) ?? null;

const totalOf = (quote: unknown): string | null => (isRecord(quote) && typeof quote.total === 'string' ? quote.total : null);

const stringFields = (value: unknown): Record<string, string> =>
  isRecord(value) ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string')) : {};

/** Reads the API's checkout error body (the generic client only knows the shared codes). */
export const checkoutFailureOf = (error: unknown): CheckoutFailure => {
  if (!(error instanceof ApiError)) return { kind: 'other', error };
  const code = error.extras.code;
  if (code === 'price_changed') return { kind: 'price_changed', total: totalOf(error.extras.quote), reason: reasonOf(error.extras.reason) };
  if (code === 'out_of_stock') return { kind: 'out_of_stock', variantId: typeof error.extras.variantId === 'string' ? error.extras.variantId : null };
  if (code === 'invalid_order' || code === 'invalid_destination') {
    const fields = stringFields(error.extras.fields);
    if (Object.keys(fields).length > 0) return { kind: 'fields', fields };
  }
  if (isCheckoutCode(code)) return { kind: 'code', code };
  return { kind: 'other', error };
};

/** "<product> just sold out", or a general line when the item is not known. */
export const outOfStockMessage = (copy: Dictionary['checkout'], items: readonly SummaryItem[], variantId: string | null): string => {
  const item = items.find((candidate) => candidate.variantId === variantId);
  return item ? fill(copy.errors.outOfStockItem, { title: item.title }) : copy.errors.codes.out_of_stock;
};

/** Field errors from the API, mapped to this form's field names. */
export const FORM_FIELDS = ['fullName', 'phone', 'phoneAlt', 'addressLine', 'note', 'communeId'] as const satisfies readonly (keyof CheckoutValues)[];
export type FormField = (typeof FORM_FIELDS)[number];

export const isFormField = (field: string): field is FormField => (FORM_FIELDS as readonly string[]).includes(field);

/** The API's field messages are English only: each refused field gets this form's own localized message. */
export const fieldMessage = (t: Dictionary, field: FormField): string => {
  if (field === 'phone' || field === 'phoneAlt') return t.validation.algerianPhone;
  if (field === 'fullName') return fill(t.validation.nameTooShort, { min: NAME_MIN_LENGTH });
  if (field === 'communeId') return t.checkout.errors.chooseCommune;
  return t.errors.validation;
};

/* Discount codes ---------------------------------------------------------- */

export type CouponMessage = { tone: 'success' | 'info' | 'error'; text: string };

const COUPON_TONE: Readonly<Record<CheckoutCoupon['status'], CouponMessage['tone']>> = {
  applied: 'success',
  better_offer_applied: 'info',
  unknown: 'error',
  expired: 'error',
  not_started: 'error',
  used_up: 'error',
  min_subtotal: 'info',
};

/** What the summary says about the code the customer typed, from the quote's answer. */
export const couponMessage = (copy: Dictionary['checkout'], locale: Locale, coupon: CheckoutCoupon): CouponMessage => ({
  tone: COUPON_TONE[coupon.status],
  text: fill(copy.coupon.statuses[coupon.status], { code: coupon.code, amount: formatPrice(locale, Number(coupon.missingAmount ?? 0)) }),
});

/** The message of a 409 price_changed: the discount rule that was lost, or the plain price change. */
export const discountLostMessage = (copy: Dictionary['checkout'], reason: PlaceDiscountReason | null): string => (reason ? copy.errors.discountLost[reason] : copy.errors.priceChanged);

type OrderBodyArgs = Pick<PlaceOrderRequest, 'source' | 'customer' | 'destination' | 'shipping' | 'note' | 'website'> & {
  locale: ContentLocaleKey;
  quote: Pick<CheckoutQuote, 'total' | 'quoteToken'>;
  /** The applied code, or "" for none. */
  couponCode: string;
};

/** The order as the customer saw it: the quote's total and token, and its code when there is one. */
export const orderBodyOf = ({ quote, couponCode, note, website, ...rest }: OrderBodyArgs): PlaceOrderRequest => ({
  ...rest,
  ...(note ? { note } : {}),
  ...(couponCode ? { couponCode } : {}),
  expectedTotal: quote.total,
  quoteToken: quote.quoteToken,
  ...(website === undefined ? {} : { website }),
});
