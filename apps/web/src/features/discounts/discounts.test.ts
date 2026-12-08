import { DISCOUNT_STATUSES, type DiscountDetail } from '@nuvora/contracts';
import { describe, expect, it } from 'vitest';
import { en } from '@/i18n/dictionaries/en';
import { EMPTY_CAMPAIGN, campaignProblems, campaignRequestOf, suggestedSlug } from './campaign-form';
import { EMPTY_CODE, EMPTY_DISCOUNT, STATUS_TONE, codeRequestOf, discountProblems, discountRequestOf, draftOfDiscount, showsCap, showsValue } from './discount-form';

const FIFTEEN = 15;
const CAP = 2000;
const MIN_SUBTOTAL = 5000;
const LIMIT = 100;
const PER_CUSTOMER = 1;
const PRIORITY = 50;
const CODE_LIMIT = 20;
const TWENTY = 20;

const detail: DiscountDetail = {
  kind: 'basket',
  id: '0190a000-0000-7000-8000-000000000001',
  name: 'Ramadan',
  title: { ar: 'تخفيض رمضان', fr: 'Promo Ramadan', en: null },
  method: 'code',
  valueType: 'percentage',
  value: '15.00',
  status: 'live',
  startsAt: '2026-03-01T08:00:00.000Z',
  endsAt: '2026-03-30T22:00:00.000Z',
  uses: 3,
  usageLimit: LIMIT,
  sales: '12000.00',
  codes: 1,
  maxDiscountAmount: '2000.00',
  minSubtotal: '5000.00',
  firstOrderOnly: true,
  usageLimitPerCustomer: PER_CUSTOMER,
  priority: PRIORITY,
  isActive: true,
  coupons: [],
};

describe('discount form', () => {
  it('draft round-trips a percentage with cap', () => {
    expect(discountRequestOf(draftOfDiscount(detail))).toEqual({
      kind: 'basket',
      name: 'Ramadan',
      title: { ar: 'تخفيض رمضان', fr: 'Promo Ramadan', en: null },
      method: 'code',
      valueType: 'percentage',
      value: FIFTEEN,
      maxDiscountAmount: CAP,
      minSubtotal: MIN_SUBTOTAL,
      firstOrderOnly: true,
      usageLimit: LIMIT,
      usageLimitPerCustomer: PER_CUSTOMER,
      priority: PRIORITY,
      startsAt: detail.startsAt,
      endsAt: detail.endsAt,
      isActive: true,
    });
  });

  it('free shipping hides value', () => {
    expect([showsValue('free_shipping'), showsCap('free_shipping')]).toEqual([false, false]);
    expect([showsValue('fixed_amount'), showsCap('fixed_amount')]).toEqual([true, false]);
    expect([showsValue('percentage'), showsCap('percentage')]).toEqual([true, true]);
    // A value left in the hidden field is not sent, and is not a problem.
    const draft = { ...EMPTY_DISCOUNT, name: 'Livraison', titleAr: 'توصيل مجاني', valueType: 'free_shipping' as const, value: 'abc', maxDiscountAmount: '10' };
    expect(discountProblems(draft)).toEqual([]);
    expect(discountRequestOf(draft)).toMatchObject({ valueType: 'free_shipping', value: null, maxDiscountAmount: null });
  });

  it('lists every problem at once', () => {
    expect(discountProblems(EMPTY_DISCOUNT)).toEqual(['name', 'titleAr', 'value']);
    expect(discountProblems({ ...EMPTY_DISCOUNT, name: 'x', titleAr: 'س', value: '120' })).toEqual(['value']);
    expect(discountProblems({ ...EMPTY_DISCOUNT, name: 'x', titleAr: 'س', value: '10', startsAt: '2026-03-02T10:00', endsAt: '2026-03-01T10:00' })).toEqual(['endsAt']);
    expect(discountRequestOf(EMPTY_DISCOUNT)).toBeNull();
  });

  it('status label per status', () => {
    expect(STATUS_TONE).toEqual({ live: 'success', scheduled: 'primary', ended: 'neutral', stopped: 'danger', used_up: 'neutral' });
    DISCOUNT_STATUSES.forEach((status) => expect(en.admin.discounts.statuses[status]).toBeTruthy());
  });

  it('generated vs typed code payload', () => {
    expect(codeRequestOf({ ...EMPTY_CODE, code: 'IGNORED', source: ' Instagram ' })).toEqual({ source: 'Instagram', usageLimit: null, expiresAt: null });
    expect(codeRequestOf({ ...EMPTY_CODE, mode: 'typed', code: ' amina10 ', usageLimit: String(CODE_LIMIT) })).toEqual({ code: 'AMINA10', usageLimit: CODE_LIMIT, expiresAt: null });
    expect(codeRequestOf({ ...EMPTY_CODE, mode: 'typed', code: 'a!' })).toBeNull();
    expect(codeRequestOf({ ...EMPTY_CODE, usageLimit: '0' })).toBeNull();
  });
});

describe('campaign form', () => {
  const ready = { ...EMPTY_CAMPAIGN, name: 'Eid 2026', titleAr: 'عروض العيد', slug: 'eid-2026', value: '20', startsAt: '2026-03-18T00:00', endsAt: '2026-03-22T23:00' };

  it('campaign draft requires dates', () => {
    expect(campaignProblems(ready)).toEqual([]);
    expect(campaignProblems({ ...ready, startsAt: '', endsAt: '' })).toEqual(['startsAt', 'endsAt']);
    expect(campaignProblems({ ...ready, endsAt: '2026-03-17T00:00' })).toEqual(['endsAt']);
    expect(campaignRequestOf({ ...ready, startsAt: '' })).toBeNull();
  });

  it('slug suggested from FR/AR title via slugify', () => {
    expect(suggestedSlug({ ...ready, titleFr: "Soldes d'été" })).toBe('soldes-d-ete');
    // An Arabic title gives no Latin slug: the internal name is used instead.
    expect(suggestedSlug({ ...ready, titleFr: '', titleEn: '' })).toBe('eid-2026');
    expect(suggestedSlug({ ...ready, name: 'عيد', titleFr: '', titleEn: '' })).toBe('');
  });

  it('target payload carries only the chosen list', () => {
    const lists = { categoryIds: ['0190a000-0000-7000-8000-00000000000a'], productIds: ['0190a000-0000-7000-8000-00000000000b'] };
    const store = campaignRequestOf({ ...ready, ...lists, target: 'store' });
    expect(store).toMatchObject({ kind: 'campaign', target: 'store', value: TWENTY });
    expect(store).not.toHaveProperty('categoryIds');
    expect(store).not.toHaveProperty('productIds');
    const categories = campaignRequestOf({ ...ready, ...lists, target: 'categories' });
    expect(categories).toMatchObject({ categoryIds: lists.categoryIds });
    expect(categories).not.toHaveProperty('productIds');
    expect(campaignRequestOf({ ...ready, ...lists, target: 'products' })).toMatchObject({ productIds: lists.productIds });
    expect(campaignProblems({ ...ready, target: 'products' })).toEqual(['productIds']);
  });
});
