/** What the checkout tells the customer about the code they typed. */
export const COUPON_STATUSES = ['applied', 'better_offer_applied', 'unknown', 'expired', 'not_started', 'used_up', 'min_subtotal'] as const;
export type CouponStatus = (typeof COUPON_STATUSES)[number];

/** Why placing an order refused a discount the summary showed (phone rules are only known then). */
export const PLACE_DISCOUNT_REASONS = [...COUPON_STATUSES, 'first_order_only', 'already_used'] as const;
export type PlaceDiscountReason = (typeof PLACE_DISCOUNT_REASONS)[number];

export type DiscountTitle = { ar: string; fr: string | null; en: string | null };

/** The one basket discount of a checkout quote. */
export type CheckoutDiscount = {
  label: string;
  amount: string;
  code: string | null;
  source: 'code' | 'automatic';
  /** Depends on the phone (first order only, uses per customer): confirmed when the order is placed. */
  conditional: boolean;
};

export type CheckoutCoupon = {
  code: string;
  status: CouponStatus;
  /** How much more to add to the basket, for `min_subtotal`. */
  missingAmount: string | null;
};

/** A seasonal campaign that priced a line. */
export type LineCampaign = { label: string; endsAt: string; showCountdown: boolean; slug: string | null };

/** The sale shown on a product card or page (cheapest variant). */
export type PublicSale = {
  price: string;
  listPrice: string;
  percent: number;
  endsAt: string | null;
  showCountdown: boolean;
  campaignSlug: string | null;
};

export type PublicCampaign = {
  slug: string;
  title: string;
  bannerUrl: string | null;
  startsAt: string;
  endsAt: string;
  showCountdown: boolean;
};

/* Back office ----------------------------------------------------------- */

export const DISCOUNT_STATUSES = ['scheduled', 'live', 'ended', 'stopped', 'used_up'] as const;
export type DiscountStatus = (typeof DISCOUNT_STATUSES)[number];

export type CouponView = {
  id: string;
  code: string;
  source: string | null;
  usageLimit: number | null;
  usageCount: number;
  expiresAt: string | null;
  isActive: boolean;
};

export type DiscountListItem = {
  kind: 'basket';
  id: string;
  name: string;
  title: DiscountTitle;
  method: 'code' | 'automatic';
  valueType: 'percentage' | 'fixed_amount' | 'free_shipping';
  value: string | null;
  status: DiscountStatus;
  startsAt: string | null;
  endsAt: string | null;
  uses: number;
  usageLimit: number | null;
  /** Total of the non-cancelled orders that used it. */
  sales: string;
  codes: number;
};

export type DiscountDetail = DiscountListItem & {
  maxDiscountAmount: string | null;
  minSubtotal: string | null;
  firstOrderOnly: boolean;
  usageLimitPerCustomer: number | null;
  priority: number;
  isActive: boolean;
  coupons: CouponView[];
};

export type CampaignListItem = {
  kind: 'campaign';
  id: string;
  name: string;
  title: DiscountTitle;
  slug: string;
  valueType: 'percentage' | 'fixed_amount';
  value: string;
  target: 'store' | 'categories' | 'products';
  status: Exclude<DiscountStatus, 'used_up'>;
  startsAt: string;
  endsAt: string;
  showCountdown: boolean;
  bannerUrl: string | null;
  /** Units sold at the campaign price, on non-cancelled orders. */
  units: number;
  sales: string;
};

export type CampaignDetail = CampaignListItem & {
  isActive: boolean;
  categoryIds: string[];
  productIds: string[];
};

export type DiscountsPage<T> = { items: T[]; total: number; page: number; pageSize: number };

/** An order that used a discount, for its detail page. */
export type DiscountOrderRow = { orderNumber: string; createdAt: string; status: string; total: string; amount: string; code: string | null };
