import type { ContentLocaleKey, LineCampaign, ParcelWeightSource } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { bestCampaign, localizedLabel, type CampaignRule } from '../discounts/discount-rules.js';

export const MONEY_DECIMALS = 2;
const ZERO = new Prisma.Decimal(0);

export type TierRow = { minQty: number; unitPrice: Prisma.Decimal; label: string | null; isActive: boolean };

/** What pricing needs from a variant; loaded by the caller (cart view or checkout). */
export type PricingItem = {
  quantity: number;
  variant: {
    id: string;
    price: Prisma.Decimal;
    weightGrams: number | null;
    product: { id: string; weightGrams: number | null; quantityTiers: readonly TierRow[]; categoryPaths: readonly string[] };
  };
};

/** The seasonal campaign that priced a line, with what the order records about it. */
export type PricedCampaign = LineCampaign & { discountId: string; value: string; valueType: string; saving: string };

export type PricedLine = {
  variantId: string;
  productId: string;
  quantity: number;
  /** The variant's own price, before any tier. */
  basePrice: string;
  /** What one unit costs on this order: the lowest of the base price, the best tier and every live campaign. */
  unitPrice: string;
  tier: { minQty: number; label: string | null } | null;
  /** Set when a campaign gave the unit price (then `tier` is null: they never stack). */
  campaign: PricedCampaign | null;
  lineTotal: string;
  /** Weight of one unit. */
  unitWeightGrams: number;
  /** The store default parcel weight was used: neither the variant nor its product has one. */
  weightIsDefault: boolean;
};

export type PricedLines = {
  lines: PricedLine[];
  subtotal: string;
  /** Basket discounts only; campaigns are already in the unit prices. Zero here, set by the quote. */
  discountTotal: string;
  totalWeightGrams: number;
  weightSource: ParcelWeightSource;
};

/**
 * The tier that applies to a quantity: active, reached (minQty ≤ quantity),
 * cheapest unit price. Null when none applies.
 */
export const bestTier = (tiers: readonly TierRow[], quantity: number): TierRow | null =>
  tiers.filter((tier) => tier.isActive && tier.minQty <= quantity).reduce<TierRow | null>((best, tier) => (best === null || tier.unitPrice.lessThan(best.unitPrice) ? tier : best), null);

const campaignOf = (rule: CampaignRule, saving: Prisma.Decimal, locale: ContentLocaleKey): PricedCampaign => ({
  discountId: rule.id,
  label: localizedLabel(rule.label, locale),
  slug: rule.slug,
  endsAt: rule.endsAt.toISOString(),
  showCountdown: rule.showCountdown,
  value: rule.value.toFixed(MONEY_DECIMALS),
  valueType: rule.valueType,
  saving: saving.toFixed(MONEY_DECIMALS),
});

const weightSourceOf =(lines: readonly PricedLine[]): ParcelWeightSource => {
  const defaulted = lines.filter((line) => line.weightIsDefault).length;
  if (defaulted === 0) return 'variants';
  return defaulted === lines.length ? 'default' : 'mixed';
};

/**
 * Prices lines the same way for the cart and for checkout (spec §2.5):
 * - quantity tiers belong to a product, so a tier is reached by the product's
 *   units summed over its lines (two sizes of one shirt count as two);
 * - a tier never raises a price: the unit price is the lower of the variant
 *   price and the best tier;
 * - weight per unit: the variant's, else its product's, else the store default
 *   (flagged);
 * - a live campaign prices from the variant price; the line takes the lowest
 *   of that, the tier price and the variant price, so a campaign never stacks
 *   with a tier or another campaign (spec §6.8).
 */
export const priceItems = (items: readonly PricingItem[], defaultWeightGrams: number, campaigns: readonly CampaignRule[] = [], locale: ContentLocaleKey = 'ar'): PricedLines => {
  const unitsByProduct = items.reduce((units, item) => units.set(item.variant.product.id, (units.get(item.variant.product.id) ?? 0) + item.quantity), new Map<string, number>());
  const lines = items.map((item): PricedLine => {
    const { variant } = item;
    const tier = bestTier(variant.product.quantityTiers, unitsByProduct.get(variant.product.id) ?? item.quantity);
    const tierApplies = tier !== null && tier.unitPrice.lessThan(variant.price) ? tier : null;
    const beforeCampaign = tierApplies?.unitPrice ?? variant.price;
    const offer = bestCampaign(campaigns, variant.product.id, variant.product.categoryPaths, variant.price);
    const sale = offer !== null && offer.price.lessThan(beforeCampaign) ? offer : null;
    const applied = sale ? null : tierApplies;
    const unitPrice = sale?.price ?? beforeCampaign;
    const knownWeight = variant.weightGrams ?? variant.product.weightGrams;
    return {
      variantId: variant.id,
      productId: variant.product.id,
      quantity: item.quantity,
      basePrice: variant.price.toFixed(MONEY_DECIMALS),
      unitPrice: unitPrice.toFixed(MONEY_DECIMALS),
      tier: applied ? { minQty: applied.minQty, label: applied.label } : null,
      campaign: sale ? campaignOf(sale.rule, variant.price.minus(sale.price).times(item.quantity), locale) : null,
      lineTotal: unitPrice.times(item.quantity).toFixed(MONEY_DECIMALS),
      unitWeightGrams: knownWeight ?? defaultWeightGrams,
      weightIsDefault: knownWeight === null,
    };
  });
  return {
    lines,
    subtotal: lines.reduce((sum, line) => sum.plus(line.lineTotal), ZERO).toFixed(MONEY_DECIMALS),
    discountTotal: ZERO.toFixed(MONEY_DECIMALS),
    totalWeightGrams: lines.reduce((sum, line) => sum + line.unitWeightGrams * line.quantity, 0),
    weightSource: weightSourceOf(lines),
  };
};
