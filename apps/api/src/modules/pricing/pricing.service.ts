import { BadRequestException, Injectable } from '@nestjs/common';
import type { CheckoutCoupon, ContentLocaleKey } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { normalizeCouponCode } from '@nuvora/validation';
import { PrismaService } from '../../database/prisma.service.js';
import { CouponGuessLimiter } from '../discounts/coupon-guess-limiter.js';
import { DiscountLookupService, type BasketCandidate, type CodeLookup, type PhoneBlock } from '../discounts/discount-lookup.service.js';
import { localizedLabel, pickBasketDiscount, type BasketRule } from '../discounts/discount-rules.js';
import { SettingsService } from '../settings/settings.service.js';
import { DeliveryOptionsService, type Destination, type ShippingChoice, type ShippingQuote } from '../shipping/options/delivery-options.service.js';
import { MONEY_DECIMALS, priceItems, type PricedLines, type PricingItem } from './pricing.js';

export type LineRequest = { variantId: string; quantity: number };

/** The one basket discount an order gets (spec §6.1), with what the order records about it. */
export type AppliedBasketDiscount = {
  rule: BasketRule;
  couponId: string | null;
  code: string | null;
  amount: string;
  label: string;
  target: 'order' | 'shipping';
  /** Carries a phone rule not checked yet (the quote has no phone). */
  conditional: boolean;
};

/** `basketDiscounts: false` prices without any basket discount: staff edits never add one (spec §6.7). */
/** `countMisses: false` honours a guessing block without counting a new miss (the order re-prices what the quote already counted). */
export type QuoteOptions = { couponCode?: string; phoneE164?: string; ipHash?: string; countMisses?: boolean; locale?: ContentLocaleKey; now?: Date; basketDiscounts?: boolean };

/** A priced order before it exists: lines, shipping snapshot and totals. Client prices are never used. */
export type OrderQuote = PricedLines & {
  shipping: ShippingQuote;
  shippingFee: string;
  total: string;
  discount: AppliedBasketDiscount | null;
  coupon: CheckoutCoupon | null;
  /** With a phone: why the discount the summary showed was dropped for it. */
  phoneBlock: PhoneBlock | null;
};

/** Only what pricing reads: the price, the weights, the product's tiers and categories. */
export const PRICING_VARIANT_SELECT = {
  id: true,
  price: true,
  weightGrams: true,
  product: {
    select: {
      id: true,
      weightGrams: true,
      quantityTiers: { select: { minQty: true, unitPrice: true, label: true, isActive: true } },
      categories: { select: { category: { select: { path: true } } } },
    },
  },
} satisfies Prisma.ProductVariantSelect;

type VariantRow = {
  id: string;
  price: Prisma.Decimal;
  weightGrams: number | null;
  product: { id: string; weightGrams: number | null; quantityTiers: PricingItem['variant']['product']['quantityTiers']; categories: { category: { path: string } }[] };
};

/** A loaded variant row as pricing reads it. */
export const pricingVariantOf = (row: VariantRow): PricingItem['variant'] => ({
  id: row.id,
  price: row.price,
  weightGrams: row.weightGrams,
  product: { id: row.product.id, weightGrams: row.product.weightGrams, quantityTiers: row.product.quantityTiers, categoryPaths: row.product.categories.map((link) => link.category.path) },
});

const ZERO = new Prisma.Decimal(0);
const hasPhoneRule = (rule: BasketRule): boolean => rule.firstOrderOnly || rule.usageLimitPerCustomer !== null;

/**
 * The one place prices are computed, for the cart and for checkout alike
 * (spec §2.5). Availability and sellability are the caller's checks.
 */
@Injectable()
export class PricingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly delivery: DeliveryOptionsService,
    private readonly discounts: DiscountLookupService,
    private readonly guesses: CouponGuessLimiter,
  ) {}

  /** Prices rows the caller has already loaded (the cart view), live campaigns included. */
  async price(items: readonly PricingItem[], locale: ContentLocaleKey = 'ar', now = new Date()): Promise<PricedLines> {
    const { defaultParcelWeightGrams } = await this.settings.get('shipping');
    return priceItems(items, defaultParcelWeightGrams, await this.discounts.liveCampaigns(now), locale);
  }

  /** Prices lines by variant id, in the order given. */
  async priceLines(lines: readonly LineRequest[], locale: ContentLocaleKey = 'ar', now = new Date()): Promise<PricedLines> {
    const variants = await this.prisma.productVariant.findMany({ where: { id: { in: lines.map((line) => line.variantId) }, deletedAt: null }, select: PRICING_VARIANT_SELECT });
    const byId = new Map(variants.map((variant) => [variant.id, variant]));
    const items = lines.map((line) => {
      const variant = byId.get(line.variantId);
      if (!variant) throw new BadRequestException({ message: 'One of the products is not available any more', code: 'unknown_variant' });
      return { quantity: line.quantity, variant: pricingVariantOf(variant) };
    });
    return this.price(items, locale, now);
  }

  /**
   * Lines plus delivery for a destination, with the order's one basket
   * discount: what checkout shows and what the order snapshots. Without a
   * phone, discounts with a phone rule apply as `conditional`; with one,
   * those the phone may not use are dropped (spec §6.4).
   */
  async quote(lines: readonly LineRequest[], choice: ShippingChoice, destination: Destination, options: QuoteOptions = {}): Promise<OrderQuote> {
    if (lines.length === 0) throw new BadRequestException({ message: 'There is nothing to order', code: 'empty_order' });
    const now = options.now ?? new Date();
    const locale = options.locale ?? 'ar';
    const priced = await this.priceLines(lines, locale, now);
    // Delivery thresholds read the subtotal before the basket discount (spec §6.3).
    const shipping = await this.delivery.quote(choice, destination, { weightGrams: priced.totalWeightGrams, weightSource: priced.weightSource, subtotal: priced.subtotal });
    const subtotal = new Prisma.Decimal(priced.subtotal);
    const fee = new Prisma.Decimal(shipping.fee);
    const lookup = options.basketDiscounts === false ? { candidates: [], coupon: null } : await this.lookupCandidates(options.couponCode, options.ipHash, options.countMisses !== false, now);
    const { candidates, phoneBlock } = await this.phoneAllowed(lookup.candidates, subtotal, fee, options.phoneE164);
    const winner = pickBasketDiscount(candidates, subtotal, fee);
    const discount = winner ? this.applied(winner, locale, options.phoneE164 === undefined) : null;
    const discountTotal = winner?.amount ?? ZERO;
    return {
      ...priced,
      discountTotal: discountTotal.toFixed(MONEY_DECIMALS),
      shipping,
      shippingFee: shipping.fee,
      total: subtotal.minus(discountTotal).plus(fee).toFixed(MONEY_DECIMALS),
      discount,
      coupon: lookup.coupon ? this.couponOutcome(lookup.coupon, lookup.candidates, winner, subtotal) : null,
      phoneBlock,
    };
  }

  /** Candidates for this quote; codes from an IP that guessed too much are answered as unknown. */
  private async lookupCandidates(rawCode: string | undefined, ipHash: string | undefined, countMisses: boolean, now: Date): Promise<{ candidates: BasketCandidate[]; coupon: CodeLookup | null }> {
    const code = rawCode?.trim() ? rawCode : null;
    const allowed = code === null || ipHash === undefined || (await this.guesses.allow(ipHash));
    const found = await this.discounts.basketCandidates(allowed ? code : null, now);
    if (!allowed && code !== null) return { candidates: found.candidates, coupon: { code: normalizeCouponCode(code), status: 'unknown' } };
    if (found.coupon?.status === 'unknown' && ipHash !== undefined && countMisses) await this.guesses.recordMiss(ipHash, found.coupon.code);
    return found;
  }

  /**
   * With a phone, drops the candidates it may not use. The reason kept is
   * the one of the discount that would have won without the phone check.
   */
  private async phoneAllowed(candidates: BasketCandidate[], subtotal: Prisma.Decimal, fee: Prisma.Decimal, phoneE164: string | undefined): Promise<{ candidates: BasketCandidate[]; phoneBlock: PhoneBlock | null }> {
    if (phoneE164 === undefined) return { candidates, phoneBlock: null };
    const blocks = await Promise.all(candidates.map((candidate) => this.discounts.phoneBlock(candidate.rule, phoneE164)));
    const wouldWin = pickBasketDiscount(candidates, subtotal, fee);
    const winnerIndex = wouldWin ? candidates.findIndex((candidate) => candidate.rule.id === wouldWin.rule.id) : -1;
    return { candidates: candidates.filter((_, index) => blocks[index] === null), phoneBlock: winnerIndex >= 0 ? blocks[winnerIndex] : null };
  }

  private applied(winner: BasketCandidate & { amount: Prisma.Decimal }, locale: ContentLocaleKey, phoneUnknown: boolean): AppliedBasketDiscount {
    return {
      rule: winner.rule,
      couponId: winner.couponId,
      code: winner.code,
      amount: winner.amount.toFixed(MONEY_DECIMALS),
      label: localizedLabel(winner.rule.label, locale),
      target: winner.rule.valueType === 'free_shipping' ? 'shipping' : 'order',
      conditional: phoneUnknown && hasPhoneRule(winner.rule),
    };
  }

  /** What the checkout tells the customer about the code they typed (spec §6.4). */
  private couponOutcome(found: CodeLookup, candidates: readonly BasketCandidate[], winner: BasketCandidate | null, subtotal: Prisma.Decimal): CheckoutCoupon {
    const typed = candidates.find((candidate) => candidate.code !== null);
    if (found.status !== 'applied' || !typed) return { code: found.code, status: found.status, missingAmount: null };
    const minimum = typed.rule.minSubtotal;
    if (minimum !== null && subtotal.lessThan(minimum)) return { code: found.code, status: 'min_subtotal', missingAmount: minimum.minus(subtotal).toFixed(MONEY_DECIMALS) };
    const lost = winner !== null && winner.rule.id !== typed.rule.id;
    return { code: found.code, status: lost ? 'better_offer_applied' : 'applied', missingAmount: null };
  }
}
