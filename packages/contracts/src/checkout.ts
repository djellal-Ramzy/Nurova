import type { ContentLocaleKey } from './catalog-admin.js';
import type { CheckoutCoupon, CheckoutDiscount, LineCampaign } from './discounts.js';
import type { DeliveryMode } from './shipping.js';

/**
 * Storefront checkout (spec §9). The browser sends what the customer chose;
 * every price, fee and total is computed by the server.
 *
 * Flow: POST /api/checkout/quote → show totals (keep `quoteToken`) →
 * POST /api/checkout/orders with an `Idempotency-Key` header (one new key per
 * attempt: after a 409 such as price_changed, send a new key with the new
 * expected total) and the cart CSRF header.
 */

/** Buy Now sends its items (1 to 10); `cart` uses this browser's (or account's) active cart. */
export type CheckoutSourceInput = { type: 'cart' } | { type: 'items'; items: { variantId: string; quantity: number }[] };

export type CheckoutShippingChoice = { deliveryMode: DeliveryMode; connectionId?: string; stopDeskId?: string };

export type CheckoutQuoteRequest = {
  source: CheckoutSourceInput;
  locale: ContentLocaleKey;
  destination: { wilayaId: number; communeId: number };
  shipping: CheckoutShippingChoice;
  /** The discount code the customer typed; the answer says what became of it in `coupon`. */
  couponCode?: string;
};

/** What the customer may see of the delivery: no carrier cost, no internal ids beyond the connection and desk chosen. */
export type CheckoutDelivery = {
  providerName: string;
  connectionId: string;
  deliveryMode: DeliveryMode;
  fee: string;
  freeShipping: boolean;
  stopDeskId: string | null;
};

export type CheckoutQuoteLine = {
  variantId: string;
  quantity: number;
  /** Before quantity tiers. */
  basePrice: string;
  unitPrice: string;
  lineTotal: string;
  tier: { minQty: number; label: string | null } | null;
  /** The seasonal campaign that set unitPrice, if any (basePrice is then the struck-through price). */
  campaign: LineCampaign | null;
};

export type CheckoutQuote = {
  lines: CheckoutQuoteLine[];
  subtotal: string;
  discountTotal: string;
  shippingFee: string;
  total: string;
  currency: 'DZD';
  delivery: CheckoutDelivery;
  /** The one basket discount (code or automatic), already in discountTotal. */
  discount: CheckoutDiscount | null;
  /** What became of the code the customer typed, when one was sent. */
  coupon: CheckoutCoupon | null;
  /** Signed proof of when the quote was shown; placing the order needs it (anti-bot minimum delay, 2 h validity). */
  quoteToken: string;
};

export type PlaceOrderRequest = {
  source: CheckoutSourceInput;
  locale: ContentLocaleKey;
  customer: { fullName: string; phone: string; phoneAlt?: string; email?: string };
  destination: { wilayaId: number; communeId: number; addressLine?: string };
  shipping: CheckoutShippingChoice;
  note?: string;
  /** The discount code of the quote the customer saw. */
  couponCode?: string;
  /** The total shown to the customer; a different server total answers 409 price_changed (with `reason` when a discount was lost). */
  expectedTotal: string;
  quoteToken: string;
  /** Where the visitor came from (task G1). Untrusted: the API keeps known keys only, capped. */
  attribution?: AttributionTouches;
  /** What the visitor agreed to. Without ads consent, ad-pixel ids are never stored. */
  consent?: CheckoutConsent;
  /** Honeypot: hidden from people, left empty. Anything in it is refused like any invalid request. */
  website?: string;
};

export const CHECKOUT_NEXT_STEPS = ['await_call', 'verify_phone'] as const;
export type CheckoutNextStep = (typeof CHECKOUT_NEXT_STEPS)[number];

export type PlacedOrderResponse = {
  orderNumber: string;
  /** Shown once: the web keeps it in an httpOnly cookie to read the order later. Null when an identical recent order is returned. */
  accessToken: string | null;
  duplicate: boolean;
  status: string;
  total: string;
  codAmount: string;
  delivery: CheckoutDelivery | null;
  nextStep: CheckoutNextStep;
};

/** Error codes a checkout client handles specifically (all others: show the message). */
export const CHECKOUT_ERROR_CODES = [
  'price_changed',
  'cart_changed',
  'empty_cart',
  'out_of_stock',
  'not_for_sale',
  'delivery_unavailable',
  'invalid_destination',
  'quote_expired',
  'too_many_orders',
] as const;
export type CheckoutErrorCode = (typeof CHECKOUT_ERROR_CODES)[number];

/** One visit's campaign data, as noted by the storefront (keys as in the URL). */
export type AttributionTouch = Partial<
  Record<'utm_source' | 'utm_medium' | 'utm_campaign' | 'utm_content' | 'utm_term' | 'fbclid' | 'gclid' | 'ttclid' | 'landing_path' | 'referrer_host' | 'at', string>
>;

/** First touch (never overwritten) and last touch; ad-pixel browser ids only with ads consent. */
export type AttributionTouches = { firstTouch?: AttributionTouch; lastTouch?: AttributionTouch; fbp?: string; fbc?: string; ttp?: string };

export type CheckoutConsent = { ads: boolean; marketing?: boolean };
