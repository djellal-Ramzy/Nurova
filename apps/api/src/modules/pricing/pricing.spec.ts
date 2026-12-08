import { Prisma } from '@nuvora/database';
import type { CampaignRule } from '../discounts/discount-rules.js';
import { bestTier, priceItems, type PricingItem, type TierRow } from './pricing.js';

const DEFAULT_WEIGHT = 1000;
const SHIRT_WEIGHT = 250;
const PRODUCT_WEIGHT = 400;
const DUO = 2;
const TRIO = 3;
const CAMPAIGN_ENDS = new Date('2026-12-31T23:00:00.000Z');

const campaign = (percent: string, id = 'eid'): CampaignRule => ({
  id,
  slug: id,
  label: { ar: 'تخفيضات', fr: 'Soldes', en: null },
  valueType: 'percentage',
  value: new Prisma.Decimal(percent),
  target: 'store',
  categoryIds: new Set(),
  productIds: new Set(),
  endsAt: CAMPAIGN_ENDS,
  showCountdown: true,
});

const tier = (minQty: number, unitPrice: string, isActive = true): TierRow => ({ minQty, unitPrice: new Prisma.Decimal(unitPrice), label: `x${minQty}`, isActive });

const item = (quantity: number, overrides: { id?: string; price?: string; weightGrams?: number | null; productId?: string; productWeight?: number | null; tiers?: TierRow[] } = {}): PricingItem => ({
  quantity,
  variant: {
    id: overrides.id ?? 'v1',
    price: new Prisma.Decimal(overrides.price ?? '2500.00'),
    weightGrams: overrides.weightGrams === undefined ? SHIRT_WEIGHT : overrides.weightGrams,
    product: { id: overrides.productId ?? 'p1', weightGrams: overrides.productWeight ?? null, quantityTiers: overrides.tiers ?? [], categoryPaths: [] },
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

  it('campaign lowers unit price and keeps basePrice', () => {
    const line = priceItems([item(DUO)], DEFAULT_WEIGHT, [campaign('20')], 'fr').lines[0];
    expect(line).toMatchObject({ basePrice: '2500.00', unitPrice: '2000.00', lineTotal: '4000.00', tier: null });
    expect(line.campaign).toEqual({ discountId: 'eid', label: 'Soldes', slug: 'eid', endsAt: CAMPAIGN_ENDS.toISOString(), showCountdown: true, value: '20.00', valueType: 'percentage', saving: '1000.00' });
  });

  it('tier and campaign: lower wins', () => {
    const tiers = [tier(DUO, '2150.00')];
    const tierWins = priceItems([item(DUO, { tiers })], DEFAULT_WEIGHT, [campaign('10')]).lines[0];
    expect(tierWins).toMatchObject({ unitPrice: '2150.00', tier: { minQty: DUO }, campaign: null });
    const campaignWins = priceItems([item(DUO, { tiers })], DEFAULT_WEIGHT, [campaign('20')]).lines[0];
    expect(campaignWins).toMatchObject({ unitPrice: '2000.00', tier: null, campaign: { discountId: 'eid' } });
  });

  it('subtotal is after campaigns; discountTotal stays for basket discounts', () => {
    const priced = priceItems([item(1), item(1, { id: 'v2', productId: 'p2', price: '1000.00' })], DEFAULT_WEIGHT, [campaign('10')]);
    expect(priced.subtotal).toBe('3150.00');
    expect(priced.discountTotal).toBe('0.00');
  });

  it('an empty list costs nothing', () => {
    expect(priceItems([], DEFAULT_WEIGHT)).toEqual({ lines: [], subtotal: '0.00', discountTotal: '0.00', totalWeightGrams: 0, weightSource: 'variants' });
  });
});
