import { Prisma } from '@nuvora/database';

type Decimal = Prisma.Decimal;

export type Localized = { ar: string; fr: string | null; en: string | null };

export type BasketRule = {
  id: string;
  label: Localized;
  valueType: 'percentage' | 'fixed_amount' | 'free_shipping';
  value: Decimal | null;
  maxDiscountAmount: Decimal | null;
  minSubtotal: Decimal | null;
  firstOrderOnly: boolean;
  usageLimitPerCustomer: number | null;
  priority: number;
  createdAt: Date;
};

export type CampaignRule = {
  id: string;
  slug: string | null;
  label: Localized;
  valueType: 'percentage' | 'fixed_amount';
  value: Decimal;
  target: 'store' | 'categories' | 'products';
  categoryIds: ReadonlySet<string>;
  productIds: ReadonlySet<string>;
  endsAt: Date;
  showCountdown: boolean;
};

export type CouponWindow = {
  isActive: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
  expiresAt: Date | null;
  usageCount: number;
  usageLimit: number | null;
  couponUsageCount: number;
  couponUsageLimit: number | null;
};

export type WindowStatus = 'ok' | 'expired' | 'not_started' | 'used_up';

const PERCENT_BASE = 100;
const HUNDRED = new Prisma.Decimal(PERCENT_BASE);
const ZERO = new Prisma.Decimal(0);

/** Rounds to the whole dinar, half up (199.5 → 200). */
const toDinar = (value: Decimal): Decimal => value.toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP);

const percentOf = (amount: Decimal, percent: Decimal): Decimal => toDinar(amount.mul(percent).div(HUNDRED));

const capped = (amount: Decimal, cap: Decimal | null): Decimal => (cap !== null && amount.gt(cap) ? cap : amount);

const atMost = (amount: Decimal, ceiling: Decimal): Decimal => Prisma.Decimal.min(amount, ceiling);

/** What a basket rule takes off; reads only the amount fields, so an order's rule snapshot can be priced too. */
export type BasketAmountRule = Pick<BasketRule, 'valueType' | 'value' | 'maxDiscountAmount'>;

export const basketAmount = (rule: BasketAmountRule, subtotal: Decimal, shippingFee: Decimal): Decimal => {
  if (rule.valueType === 'free_shipping') return shippingFee;
  const value = rule.value ?? ZERO;
  if (rule.valueType === 'fixed_amount') return atMost(toDinar(value), subtotal);
  return atMost(capped(percentOf(subtotal, value), rule.maxDiscountAmount), subtotal);
};

const meetsMinimum = (rule: BasketRule, subtotal: Decimal): boolean =>
  rule.minSubtotal === null || subtotal.gte(rule.minSubtotal);

/** Larger amount first, then the lower priority number, then the older rule. */
const compareOffers = (a: { rule: BasketRule; amount: Decimal }, b: { rule: BasketRule; amount: Decimal }): number => {
  const byAmount = b.amount.comparedTo(a.amount);
  if (byAmount !== 0) return byAmount;
  const byPriority = a.rule.priority - b.rule.priority;
  if (byPriority !== 0) return byPriority;
  return a.rule.createdAt.getTime() - b.rule.createdAt.getTime();
};

export const pickBasketDiscount = <T extends { rule: BasketRule }>(
  candidates: readonly T[],
  subtotal: Decimal,
  shippingFee: Decimal,
): (T & { amount: Decimal }) | null => {
  const offers = candidates
    .filter((candidate) => meetsMinimum(candidate.rule, subtotal))
    .map((candidate) => ({ ...candidate, amount: basketAmount(candidate.rule, subtotal, shippingFee) }))
    .filter((offer) => offer.amount.gt(ZERO))
    .sort(compareOffers);
  return offers[0] ?? null;
};

export const campaignUnitPrice = (rule: CampaignRule, unitPrice: Decimal): Decimal => {
  const off = rule.valueType === 'percentage' ? percentOf(unitPrice, rule.value) : toDinar(rule.value);
  return Prisma.Decimal.max(unitPrice.sub(off), ZERO);
};

/** A category path looks like `/root/child`; a chosen category covers every path through it. */
const pathCrosses = (path: string, categoryId: string): boolean => path.split('/').includes(categoryId);

export const campaignTargets = (rule: CampaignRule, productId: string, categoryPaths: readonly string[]): boolean => {
  if (rule.target === 'store') return true;
  if (rule.target === 'products') return rule.productIds.has(productId);
  return categoryPaths.some((path) => [...rule.categoryIds].some((id) => pathCrosses(path, id)));
};

export const bestCampaign = (
  rules: readonly CampaignRule[],
  productId: string,
  categoryPaths: readonly string[],
  unitPrice: Decimal,
): { rule: CampaignRule; price: Decimal } | null => {
  const offers = rules
    .filter((rule) => campaignTargets(rule, productId, categoryPaths))
    .map((rule) => ({ rule, price: campaignUnitPrice(rule, unitPrice) }))
    .filter((offer) => offer.price.lt(unitPrice))
    .sort((a, b) => a.price.comparedTo(b.price));
  return offers[0] ?? null;
};

const reached = (count: number, limit: number | null): boolean => limit !== null && count >= limit;

export const couponWindowStatus = (window: CouponWindow, now: Date): WindowStatus => {
  if (window.startsAt !== null && window.startsAt > now) return 'not_started';
  const ended = [window.endsAt, window.expiresAt].some((end) => end !== null && end <= now);
  if (!window.isActive || ended) return 'expired';
  if (reached(window.usageCount, window.usageLimit) || reached(window.couponUsageCount, window.couponUsageLimit)) {
    return 'used_up';
  }
  return 'ok';
};

export const localizedLabel = (label: Localized, locale: 'ar' | 'fr' | 'en'): string => {
  if (locale === 'en') return label.en ?? label.fr ?? label.ar;
  if (locale === 'fr') return label.fr ?? label.ar;
  return label.ar;
};
