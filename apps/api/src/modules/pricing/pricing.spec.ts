import { Prisma } from '@nuvora/database';
import { bestTier, priceItems, type PricingItem, type TierRow } from './pricing.js';

const DEFAULT_WEIGHT = 1000;
const SHIRT_WEIGHT = 250;
const PRODUCT_WEIGHT = 400;
const DUO = 2;
const TRIO = 3;

const tier = (minQty: number, unitPrice: string, isActive = true): TierRow => ({ minQty, unitPrice: new Prisma.Decimal(unitPrice), label: `x${minQty}`, isActive });

const item = (quantity: number, overrides: { id?: string; price?: string; weightGrams?: number | null; productId?: string; productWeight?: number | null; tiers?: TierRow[] } = {}): PricingItem => ({
  quantity,
  variant: {
    id: overrides.id ?? 'v1',
    price: new Prisma.Decimal(overrides.price ?? '2500.00'),
    weightGrams: overrides.weightGrams === undefined ? SHIRT_WEIGHT : overrides.weightGrams,
    product: { id: overrides.productId ?? 'p1', weightGrams: overrides.productWeight ?? null, quantityTiers: overrides.tiers ?? [] },
  },
});

describe('pricing', () => {
  it('tier from min qty: applies once the quantity reaches it, not before', () => {
    const tiers = [tier(DUO, '2150.00')];
    expect(priceItems([item(1, { tiers })], DEFAULT_WEIGHT).lines[0]).toMatchObject({ unitPrice: '2500.00', tier: null, lineTotal: '2500.00' });
    expect(priceItems([item(DUO, { tiers })], DEFAULT_WEIGHT).lines[0]).toMatchObject({ unitPrice: '2150.00', basePrice: '2500.00', tier: { minQty: DUO, label: 'x2' }, lineTotal: '4300.00' });
  });

  it('best tier wins among those reached', () => {
    const tiers = [tier(DUO, '2300.00'), tier(TRIO, '2100.00')];
    expect(bestTier(tiers, TRIO)?.minQty).toBe(TRIO);
    expect(bestTier(tiers, DUO)?.minQty).toBe(DUO);
    expect(priceItems([item(TRIO, { tiers })], DEFAULT_WEIGHT).subtotal).toBe('6300.00');
  });

  it('inactive tier ignored', () => {
    const tiers = [tier(DUO, '2300.00'), tier(TRIO, '1900.00', false)];
    expect(priceItems([item(TRIO, { tiers })], DEFAULT_WEIGHT).lines[0]).toMatchObject({ unitPrice: '2300.00', tier: { minQty: DUO } });
  });

  it('counts a product units across its variants and never raises a price', () => {
    const tiers = [tier(DUO, '2200.00')];
    const priced = priceItems([item(1, { id: 'small', tiers }), item(1, { id: 'large', price: '2000.00', tiers })], DEFAULT_WEIGHT);
    expect(priced.lines.map((line) => line.unitPrice)).toEqual(['2200.00', '2000.00']);
    expect(priced.lines[1].tier).toBeNull();
    expect(priced.subtotal).toBe('4200.00');
    expect(priced.discountTotal).toBe('0.00');
  });

  it('default weight used and flagged; product weight is not a default', () => {
    const known = priceItems([item(DUO)], DEFAULT_WEIGHT);
    expect(known).toMatchObject({ totalWeightGrams: SHIRT_WEIGHT * DUO, weightSource: 'variants' });

    const inherited = priceItems([item(1, { weightGrams: null, productWeight: PRODUCT_WEIGHT })], DEFAULT_WEIGHT);
    expect(inherited.lines[0]).toMatchObject({ unitWeightGrams: PRODUCT_WEIGHT, weightIsDefault: false });

    const unknown = priceItems([item(DUO, { weightGrams: null })], DEFAULT_WEIGHT);
    expect(unknown.lines[0]).toMatchObject({ unitWeightGrams: DEFAULT_WEIGHT, weightIsDefault: true });
    expect(unknown).toMatchObject({ totalWeightGrams: DEFAULT_WEIGHT * DUO, weightSource: 'default' });

    const mixed = priceItems([item(1), item(1, { id: 'v2', productId: 'p2', weightGrams: null })], DEFAULT_WEIGHT);
    expect(mixed).toMatchObject({ totalWeightGrams: SHIRT_WEIGHT + DEFAULT_WEIGHT, weightSource: 'mixed' });
  });

  it('an empty list costs nothing', () => {
    expect(priceItems([], DEFAULT_WEIGHT)).toEqual({ lines: [], subtotal: '0.00', discountTotal: '0.00', totalWeightGrams: 0, weightSource: 'variants' });
  });
});
