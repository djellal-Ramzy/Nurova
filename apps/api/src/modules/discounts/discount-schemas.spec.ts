import { describe, expect, it } from 'vitest';
import { COUPON_STATUSES } from '@nuvora/contracts';
import { campaignInputSchema, couponInputSchema, discountInputSchema, normalizeCouponCode } from '@nuvora/validation';

const LONGEST_CODE = 32;
const START = '2026-12-20T00:00:00.000Z';
const END = '2026-12-31T00:00:00.000Z';
const TOO_HIGH_PERCENT = 95;
const TWENTY_PERCENT = 20;

const title = { ar: 'تخفيضات العيد' };
const campaign = {
  name: 'Eid',
  title,
  slug: 'eid',
  valueType: 'percentage',
  value: TWENTY_PERCENT,
  target: 'store',
  startsAt: START,
  endsAt: END,
};

describe('coupon codes', () => {
  it('normalizes codes', () => {
    expect(normalizeCouponCode(' amina10 ')).toBe('AMINA10');
  });

  it('rejects codes with spaces, too short or too long', () => {
    expect(couponInputSchema.safeParse({ code: 'A B' }).success).toBe(false);
    expect(couponInputSchema.safeParse({ code: 'AB' }).success).toBe(false);
    expect(couponInputSchema.safeParse({ code: 'A'.repeat(LONGEST_CODE + 1) }).success).toBe(false);
    expect(couponInputSchema.safeParse({ code: 'amina-10' }).success).toBe(true);
  });

  it('lets a code be generated when none is given', () => {
    expect(couponInputSchema.safeParse({ source: 'influencer: Amina' }).success).toBe(true);
  });
});

describe('basket discounts', () => {
  it('accepts free shipping without a value', () => {
    expect(discountInputSchema.safeParse({ name: 'Free delivery', title, method: 'automatic', valueType: 'free_shipping' }).success).toBe(true);
  });

  it('needs a value for a percentage', () => {
    expect(discountInputSchema.safeParse({ name: 'Ten', title, method: 'code', valueType: 'percentage' }).success).toBe(false);
  });
});

describe('campaigns', () => {
  it('accepts a dated store-wide campaign', () => {
    expect(campaignInputSchema.safeParse(campaign).success).toBe(true);
  });

  it('rejects an end before the start', () => {
    expect(campaignInputSchema.safeParse({ ...campaign, startsAt: END, endsAt: START }).success).toBe(false);
  });

  it('needs categories when it targets categories', () => {
    expect(campaignInputSchema.safeParse({ ...campaign, target: 'categories', categoryIds: [] }).success).toBe(false);
  });

  it('keeps percentages between 1 and 90', () => {
    expect(campaignInputSchema.safeParse({ ...campaign, value: 0 }).success).toBe(false);
    expect(campaignInputSchema.safeParse({ ...campaign, value: TOO_HIGH_PERCENT }).success).toBe(false);
  });

  it('rejects a slug with capitals or spaces', () => {
    expect(campaignInputSchema.safeParse({ ...campaign, slug: 'Eid Sale' }).success).toBe(false);
  });
});

describe('contracts', () => {
  it('lists the coupon statuses of the spec', () => {
    expect(COUPON_STATUSES).toEqual(['applied', 'better_offer_applied', 'unknown', 'expired', 'not_started', 'used_up', 'min_subtotal']);
  });
});
