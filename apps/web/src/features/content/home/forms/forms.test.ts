import { SECTION_KINDS, sectionConfigSchemas } from '@nuvora/validation';
import { describe, expect, test } from 'vitest';
import { ar } from '@/i18n/dictionaries/ar';
import { en } from '@/i18n/dictionaries/en';
import { fr } from '@/i18n/dictionaries/fr';
import { defaultSections } from '../default-sections';
import { emptyConfig, issuesToFieldErrors, toConfig, toDraft, validateDraft, withRailSource } from './section-draft';

const copy = en.admin.content.forms;
const DEFAULTS = defaultSections({ ar, fr, en });
const MIN_ITEMS = 2;

describe('issuesToFieldErrors', () => {
  test("issuesToFieldErrors maps 'items.1.title.ar' to the right field", () => {
    const errors = issuesToFieldErrors([{ path: 'items.1.title.ar', code: 'too_small', origin: 'string' }], copy);
    expect(errors).toEqual({ 'items.1.title.ar': copy.required });
  });

  test('an API issue without a code still lands on its field', () => {
    expect(issuesToFieldErrors([{ path: 'primaryCta.href', message: 'Invalid string' }], copy)).toEqual({
      'primaryCta.href': copy.invalid,
    });
  });

  test('a too short list and an unsafe link get their own messages', () => {
    const errors = issuesToFieldErrors(
      [
        { path: 'items', code: 'too_small', origin: 'array', minimum: MIN_ITEMS },
        { path: 'cta.href', code: 'invalid_format' },
      ],
      copy,
    );
    expect(errors.items).toBe(copy.tooFewItems.replace('{min}', String(MIN_ITEMS)));
    expect(errors['cta.href']).toBe(copy.hrefInvalid);
  });
});

describe('emptyConfig', () => {
  test.each(SECTION_KINDS)('emptyConfig(%s) produces a value each form can render', (kind) => {
    const draft = emptyConfig(kind);
    expect(draft).toBeTypeOf('object');
    expect(toDraft(kind, toConfig(kind, draft))).toEqual(draft);
  });

  test('an empty draft only fails on fields the owner must fill', () => {
    const errors = validateDraft('categories', emptyConfig('categories'), copy);
    expect(Object.keys(errors)).toEqual(['title.ar']);
  });
});

describe('draft round trip', () => {
  test.each(DEFAULTS.map((section) => [section.kind, section.config] as const))(
    'the built-in %s section survives toDraft → toConfig',
    (kind, config) => {
      const draft = toDraft(kind, config);
      expect(validateDraft(kind, draft, copy)).toEqual({});
      expect(sectionConfigSchemas[kind].parse(toConfig(kind, draft))).toEqual(sectionConfigSchemas[kind].parse(config));
    },
  );

  test('empty optional parts are dropped, not sent as blanks', () => {
    const draft = toDraft('hero', DEFAULTS[0]?.config);
    const config = toConfig('hero', { ...draft, secondaryCta: emptyConfig('hero').secondaryCta }) as Record<string, unknown>;
    expect(config).not.toHaveProperty('secondaryCta');
    expect(config).not.toHaveProperty('eyebrow');
    expect(config).not.toHaveProperty('image');
  });
});

const UUID_A = '5b1f4d52-7c1e-4d3a-9a52-0f1e2d3c4b5a';
const UUID_B = '8c2e5a63-8d2f-4e4b-8b63-1a2f3e4d5c6b';
const RAIL_COUNT = 8;

const railConfig = (extra: Record<string, unknown>): Record<string, unknown> => ({
  title: { ar: 'الأكثر مبيعًا' },
  count: RAIL_COUNT,
  seeAll: true,
  ...extra,
});

describe('product rail drafts', () => {
  test('rail draft drops fields of other sources', () => {
    const picked = { ...toDraft('product_rail', railConfig({ source: 'picked', productIds: [UUID_A, UUID_B] })) };
    expect(picked.productIds).toEqual([UUID_A, UUID_B]);
    const onSale = withRailSource(picked, 'on_sale');
    const config = toConfig('product_rail', onSale) as Record<string, unknown>;
    expect(config).not.toHaveProperty('productIds');
    expect(config).not.toHaveProperty('categoryId');
    expect(sectionConfigSchemas.product_rail.safeParse(config).success).toBe(true);
  });

  test('stale fields in a draft are not sent for another source', () => {
    const stale = { ...emptyConfig('product_rail'), title: { ar: 'x', fr: '', en: '' }, source: 'best_sellers' as const, categoryId: UUID_A, productIds: [UUID_B] };
    const config = toConfig('product_rail', stale) as Record<string, unknown>;
    expect(config).not.toHaveProperty('productIds');
    expect(config).not.toHaveProperty('categoryId');
  });

  test.each([
    ['best_sellers', {}],
    ['on_sale', {}],
    ['category', { categoryId: UUID_A }],
    ['picked', { productIds: [UUID_A, UUID_B] }],
  ])('rail draft round-trips the %s source', (source, extra) => {
    const stored = railConfig({ source, ...extra });
    const draft = toDraft('product_rail', stored);
    expect(draft.source).toBe(source);
    expect(draft.productIds).toEqual('productIds' in extra ? extra.productIds : []);
    expect(sectionConfigSchemas.product_rail.parse(toConfig('product_rail', draft))).toEqual(sectionConfigSchemas.product_rail.parse(stored));
  });

  test('form problems per source', () => {
    const base = { ...emptyConfig('product_rail'), title: { ar: 'x', fr: '', en: '' } };
    expect(validateDraft('product_rail', { ...base, source: 'category' }, copy)).toEqual({ categoryId: copy.categoryRequired });
    expect(validateDraft('product_rail', { ...base, source: 'picked' }, copy)).toEqual({ productIds: copy.productsRequired });
    expect(validateDraft('product_rail', { ...base, source: 'on_sale' }, copy)).toEqual({});
  });
});

describe('spotlight draft', () => {
  test('spotlight draft needs a campaign', () => {
    const draft = emptyConfig('campaign_spotlight');
    expect(validateDraft('campaign_spotlight', draft, copy)).toEqual({ campaignId: copy.campaignRequired });
    expect(validateDraft('campaign_spotlight', { ...draft, campaignId: UUID_A }, copy)).toEqual({});
  });

  test('a blank title is not sent', () => {
    const config = toConfig('campaign_spotlight', { ...emptyConfig('campaign_spotlight'), campaignId: UUID_A }) as Record<string, unknown>;
    expect(config).not.toHaveProperty('title');
  });
});
