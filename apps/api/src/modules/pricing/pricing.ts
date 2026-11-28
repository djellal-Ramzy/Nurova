import type { ParcelWeightSource } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';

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
    product: { id: string; weightGrams: number | null; quantityTiers: readonly TierRow[] };
  };
};

export type PricedLine = {
  variantId: string;
  productId: string;
  quantity: number;
  /** The variant's own price, before any tier. */
  basePrice: string;
  /** What one unit costs on this order: the best tier when it beats the base price. */
  unitPrice: string;
  tier: { minQty: number; label: string | null } | null;
  lineTotal: string;
  /** Weight of one unit. */
  unitWeightGrams: number;
  /** The store default parcel weight was used: neither the variant nor its product has one. */
  weightIsDefault: boolean;
};

export type PricedLines = {
  lines: PricedLine[];
  subtotal: string;
  /** Discounts are out of scope for now; the field keeps the seam (spec §2.7). */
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

const weightSourceOf = (lines: readonly PricedLine[]): ParcelWeightSource => {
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
 *   (flagged).
 */
export const priceItems = (items: readonly PricingItem[], defaultWeightGrams: number): PricedLines => {
  const unitsByProduct = items.reduce((units, item) => units.set(item.variant.product.id, (units.get(item.variant.product.id) ?? 0) + item.quantity), new Map<string, number>());
  const lines = items.map((item): PricedLine => {
    const { variant } = item;
    const tier = bestTier(variant.product.quantityTiers, unitsByProduct.get(variant.product.id) ?? item.quantity);
    const applied = tier !== null && tier.unitPrice.lessThan(variant.price) ? tier : null;
    const unitPrice = applied?.unitPrice ?? variant.price;
    const knownWeight = variant.weightGrams ?? variant.product.weightGrams;
    return {
      variantId: variant.id,
      productId: variant.product.id,
      quantity: item.quantity,
      basePrice: variant.price.toFixed(MONEY_DECIMALS),
      unitPrice: unitPrice.toFixed(MONEY_DECIMALS),
      tier: applied ? { minQty: applied.minQty, label: applied.label } : null,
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
