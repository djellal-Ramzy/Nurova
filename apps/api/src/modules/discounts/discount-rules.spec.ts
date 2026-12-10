import { Prisma } from '@nuvora/database';
import { describe, expect, it } from 'vitest';
import {
  basketAmount,
  bestCampaign,
  campaignTargets,
  campaignUnitPrice,
  couponWindowStatus,
  localizedLabel,
  pickBasketDiscount,
  type BasketRule,
  type CampaignRule,
} from './discount-rules.js';

const dec = (value: string): Prisma.Decimal => new Prisma.Decimal(value);
const CENTS = 2;
const money = (value: Prisma.Decimal): string => value.toFixed(CENTS);

const NOW = new Date('2026-12-20T12:00:00.000Z');
const BEFORE = new Date('2026-12-19T12:00:00.000Z');
const AFTER = new Date('2026-12-21T12:00:00.000Z');
const EARLIER = new Date('2026-11-01T00:00:00.000Z');
const LATER = new Date('2026-12-01T00:00:00.000Z');
const HIGH_PRIORITY = 10;
const LOW_PRIORITY = 100;
const ONE_USE = 1;

const ZERO = dec('0');
const TEN_PERCENT = dec('10');
const TWENTY_PERCENT = dec('20');
const THIRTY_PERCENT = dec('30');
const FIVE_PERCENT = dec('5');
const FIFTEEN_PERCENT = dec('15');
const TINY_PERCENT = dec('0.1');
const ONE_DINAR = dec('1');
const SUBTOTAL = dec('10000');
const BIG_SUBTOTAL = dec('50000');
const CAP = dec('3000');
const ODD_SUBTOTAL = dec('1995');
const FIXED_OFF = dec('5000');
const SMALL_SUBTOTAL = dec('3000');
const FEE = dec('600');
const MINIMUM = dec('8000');
const BELOW_MINIMUM = dec('5000');
const PRICE_999 = dec('999');
const PRICE_1000 = dec('1000');
const FIXED_1500 = dec('1500');

const basket = (overrides: Partial<BasketRule> = {}): BasketRule => ({
  id: 'b1',
  label: { ar: 'خصم', fr: null, en: null },
  valueType: 'percentage',
  value: TEN_PERCENT,
  maxDiscountAmount: null,
  minSubtotal: null,
  firstOrderOnly: false,
  usageLimitPerCustomer: null,
  priority: LOW_PRIORITY,
  createdAt: LATER,
  ...overrides,
});

const campaign = (overrides: Partial<CampaignRule> = {}): CampaignRule => ({
  id: 'c1',
  slug: 'eid',
  label: { ar: 'العيد', fr: 'Aïd', en: null },
  valueType: 'percentage',
  value: TWENTY_PERCENT,
  target: 'store',
  categoryIds: new Set(),
  productIds: new Set(),
  endsAt: AFTER,
  showCountdown: true,
  ...overrides,
});

describe('basketAmount', () => {
  it('caps a percentage', () => {
    expect(money(basketAmount(basket({ maxDiscountAmount: CAP }), BIG_SUBTOTAL, ZERO))).toBe('3000.00');
  });

  it('rounds a percentage half up to the dinar', () => {
    expect(money(basketAmount(basket(), ODD_SUBTOTAL, ZERO))).toBe('200.00');
  });

  it('never takes more than the subtotal for a fixed amount', () => {
    expect(money(basketAmount(basket({ valueType: 'fixed_amount', value: FIXED_OFF }), SMALL_SUBTOTAL, ZERO))).toBe('3000.00');
  });

  it('gives free shipping the fee, and nothing when delivery is already free', () => {
    const free = basket({ valueType: 'free_shipping', value: null });
    expect(money(basketAmount(free, SMALL_SUBTOTAL, FEE))).toBe('600.00');
    expect(money(basketAmount(free, SMALL_SUBTOTAL, ZERO))).toBe('0.00');
  });
});

describe('pickBasketDiscount', () => {
  it('drops a discount whose minimum is not reached', () => {
    expect(pickBasketDiscount([{ rule: basket({ minSubtotal: MINIMUM }) }], BELOW_MINIMUM, ZERO)).toBeNull();
  });

  it('takes the largest, then the lower priority number, then the older', () => {
    const small = { rule: basket({ id: 'small', value: FIVE_PERCENT }) };
    const big = { rule: basket({ id: 'big', value: FIFTEEN_PERCENT }) };
    expect(pickBasketDiscount([small, big], SUBTOTAL, ZERO)?.rule.id).toBe('big');

    const urgent = { rule: basket({ id: 'urgent', priority: HIGH_PRIORITY }) };
    const normal = { rule: basket({ id: 'normal' }) };
    expect(pickBasketDiscount([normal, urgent], SUBTOTAL, ZERO)?.rule.id).toBe('urgent');

    const old = { rule: basket({ id: 'old', createdAt: EARLIER }) };
    expect(pickBasketDiscount([normal, old], SUBTOTAL, ZERO)?.rule.id).toBe('old');
  });

  it('returns the amount with the winner', () => {
    expect(money(pickBasketDiscount([{ rule: basket() }], SUBTOTAL, ZERO)?.amount ?? ZERO)).toBe('1000.00');
  });

  it('ignores a discount worth nothing', () => {
    expect(pickBasketDiscount([{ rule: basket({ valueType: 'free_shipping', value: null }) }], SMALL_SUBTOTAL, ZERO)).toBeNull();
  });
});

describe('campaigns', () => {
  it('rounds the campaign price to the dinar and never goes below zero', () => {
    expect(money(campaignUnitPrice(campaign(), PRICE_999))).toBe('799.00');
    expect(money(campaignUnitPrice(campaign({ valueType: 'fixed_amount', value: FIXED_1500 }), PRICE_1000))).toBe('0.00');
  });

  it('does not stack campaigns: the lowest price wins', () => {
    const ten = campaign({ id: 'ten', value: TEN_PERCENT });
    const thirty = campaign({ id: 'thirty', value: THIRTY_PERCENT });
    const best = bestCampaign([ten, thirty], 'p1', [], PRICE_1000);
    expect(best?.rule.id).toBe('thirty');
    expect(money(best?.price ?? ZERO)).toBe('700.00');
  });

  it('covers sub-categories of a chosen category', () => {
    const paths = ['/a/b'];
    expect(campaignTargets(campaign({ target: 'categories', categoryIds: new Set(['b']) }), 'p1', paths)).toBe(true);
    expect(campaignTargets(campaign({ target: 'categories', categoryIds: new Set(['a']) }), 'p1', paths)).toBe(true);
    expect(campaignTargets(campaign({ target: 'categories', categoryIds: new Set(['c']) }), 'p1', paths)).toBe(false);
  });

  it('targets chosen products only', () => {
    const chosen = campaign({ target: 'products', productIds: new Set(['p1']) });
    expect(campaignTargets(chosen, 'p1', [])).toBe(true);
    expect(campaignTargets(chosen, 'p2', [])).toBe(false);
  });

  it('gives nothing when the campaign would not lower the price', () => {
    expect(bestCampaign([campaign({ value: TINY_PERCENT })], 'p1', [], ONE_DINAR)).toBeNull();
  });
});

describe('couponWindowStatus', () => {
  const open = {
    isActive: true,
    startsAt: null,
    endsAt: null,
    expiresAt: null,
    usageCount: 0,
    usageLimit: null,
    couponUsageCount: 0,
    couponUsageLimit: null,
  };

  it('reports each window state', () => {
    expect(couponWindowStatus(open, NOW)).toBe('ok');
    expect(couponWindowStatus({ ...open, startsAt: AFTER }, NOW)).toBe('not_started');
    expect(couponWindowStatus({ ...open, endsAt: BEFORE }, NOW)).toBe('expired');
    expect(couponWindowStatus({ ...open, expiresAt: BEFORE }, NOW)).toBe('expired');
    expect(couponWindowStatus({ ...open, isActive: false }, NOW)).toBe('expired');
    expect(couponWindowStatus({ ...open, usageCount: ONE_USE, usageLimit: ONE_USE }, NOW)).toBe('used_up');
    expect(couponWindowStatus({ ...open, couponUsageCount: ONE_USE, couponUsageLimit: ONE_USE }, NOW)).toBe('used_up');
  });
});

describe('localizedLabel', () => {
  it('falls back from English to French to Arabic', () => {
    expect(localizedLabel({ ar: 'ع', fr: 'F', en: null }, 'en')).toBe('F');
    expect(localizedLabel({ ar: 'ع', fr: null, en: null }, 'en')).toBe('ع');
    expect(localizedLabel({ ar: 'ع', fr: null, en: 'E' }, 'fr')).toBe('ع');
  });
});
