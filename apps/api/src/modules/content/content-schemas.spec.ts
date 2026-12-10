import { describe, expect, it } from 'vitest';
import type { PageKey as ContractPageKey, PublicSection, SectionKind as ContractSectionKind } from '@nuvora/contracts';
import {
  BANNER_LAYOUTS,
  BANNER_TONES,
  imagePublicIds,
  parseSectionConfig,
  SINGLETON_KINDS,
  type PageKey,
  type ProductRailSource,
  type PromiseIcon,
  type SectionKind,
} from '@nuvora/validation';

// Drift guards: contracts repeats these lists, so any divergence must fail `pnpm check-types`.
type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Expect<T extends true> = T;
type SectionOf<K extends PublicSection['kind']> = Extract<PublicSection, { kind: K }>;

export type ContractsMatchValidation = [
  Expect<Equal<ContractPageKey, PageKey>>,
  Expect<Equal<ContractSectionKind, SectionKind>>,
  Expect<Equal<PublicSection['kind'], SectionKind>>,
  Expect<Equal<SectionOf<'promises'>['items'][number]['icon'], PromiseIcon>>,
  Expect<Equal<SectionOf<'banner'>['tone'], (typeof BANNER_TONES)[number]>>,
  Expect<Equal<SectionOf<'banner'>['layout'], (typeof BANNER_LAYOUTS)[number]>>,
  Expect<Equal<SectionOf<'product_rail'>['source'], ProductRailSource>>,
];

const STEPS_MIN = 2;
const STEPS_MAX = 6;
const COLLECTIONS_MAX = 4;
const NEW_ARRIVALS_MAX = 12;
const NEW_ARRIVALS_DEFAULT = 8;
const SPOTLIGHT_MIN = 4;
const SPOTLIGHT_MAX = 12;
const SPOTLIGHT_DEFAULT = 8;
const RAIL_MAX = 24;
const UUID_TAIL_LENGTH = 12;
const IMAGE_WIDTH = 800;
const IMAGE_HEIGHT = 400;

const cta = { label: { ar: 'تسوق' }, href: '/shop' };
const hero = { title: { ar: 'عنوان' }, lead: { ar: 'نص' }, primaryCta: cta };
const stepItem = { title: { ar: 'خطوة' }, body: { ar: 'وصف' } };
const collectionItem = { label: { ar: 'مجموعة' }, href: '/shop' };

const heroWithHref = (href: string) => ({ ...hero, primaryCta: { label: { ar: 'تسوق' }, href } });
const repeat = <T>(item: T, count: number): T[] => Array.from({ length: count }, () => item);

describe('parseSectionConfig', () => {
  it('accepts a minimal hero', () => {
    expect(parseSectionConfig('hero', hero).ok).toBe(true);
  });

  it('rejects a hero without Arabic title', () => {
    const result = parseSectionConfig('hero', { ...hero, title: { fr: 'Titre' } });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.map((issue) => issue.path)).toContain('title.ar');
  });

  it.each(['javascript:alert(1)', '//evil.com', 'http://x.dz', 'mailto:a@b'])('rejects unsafe href %s', (href) => {
    expect(parseSectionConfig('hero', heroWithHref(href)).ok).toBe(false);
  });

  it.each(['/shop', '/shop#top', '#how-it-works', 'https://nuvora.dz/x'])('accepts safe href %s', (href) => {
    expect(parseSectionConfig('hero', heroWithHref(href)).ok).toBe(true);
  });

  it('bounds repeatable items', () => {
    expect(parseSectionConfig('steps', { title: { ar: 'ك' }, items: repeat(stepItem, STEPS_MIN - 1) }).ok).toBe(false);
    expect(parseSectionConfig('steps', { title: { ar: 'ك' }, items: repeat(stepItem, STEPS_MAX + 1) }).ok).toBe(false);
    expect(parseSectionConfig('steps', { title: { ar: 'ك' }, items: repeat(stepItem, STEPS_MIN) }).ok).toBe(true);
    expect(parseSectionConfig('collections', { title: { ar: 'ك' }, items: repeat(collectionItem, COLLECTIONS_MAX + 1) }).ok).toBe(false);
    expect(parseSectionConfig('collections', { title: { ar: 'ك' }, items: repeat(collectionItem, COLLECTIONS_MAX) }).ok).toBe(true);
  });

  it('lets a category tile omit its name and link, but not a plain link tile', () => {
    const category = '01a250ef-97d9-793c-9442-56b81e7e778a';
    const parse = (item: object) => parseSectionConfig('collections', { title: { ar: 'ك' }, items: [item] });
    expect(parse({ category }).ok).toBe(true);
    expect(parse({ category: 'not-an-id' }).ok).toBe(false);
    const missing = parse({ label: { ar: 'ك' } });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.issues.map((issue) => issue.path)).toEqual(['items.0.href']);
    expect(parse({}).ok).toBe(false);
  });

  it('defaults new_arrivals count to 8', () => {
    const result = parseSectionConfig('new_arrivals', { title: { ar: 'ك' } });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.config).toMatchObject({ count: NEW_ARRIVALS_DEFAULT });
  });

  it('rejects new_arrivals count 13', () => {
    expect(parseSectionConfig('new_arrivals', { title: { ar: 'ك' }, count: NEW_ARRIVALS_MAX + 1 }).ok).toBe(false);
  });

  describe('campaign_spotlight', () => {
    const campaignId = '01a250ef-97d9-793c-9442-56b81e7e778a';
    const issuePaths = (config: object): string[] => {
      const result = parseSectionConfig('campaign_spotlight', config);
      return result.ok ? [] : result.issues.map((issue) => issue.path);
    };

    it('needs a campaign id and a count in bounds', () => {
      const ok = parseSectionConfig('campaign_spotlight', { campaignId });
      expect(ok.ok).toBe(true);
      if (ok.ok) expect(ok.config).toMatchObject({ count: SPOTLIGHT_DEFAULT });
      expect(issuePaths({ campaignId, count: SPOTLIGHT_MIN - 1 })).toContain('count');
      expect(issuePaths({ campaignId, count: SPOTLIGHT_MAX + 1 })).toContain('count');
      expect(issuePaths({})).toContain('campaignId');
    });
  });

  describe('product_rail', () => {
    const categoryId = '01a250ef-97d9-793c-9442-56b81e7e778a';
    const title = { ar: 'ك' };
    const productId = (index: number): string => `01a250ef-97d9-793c-9442-${String(index).padStart(UUID_TAIL_LENGTH, '0')}`;
    const ids = (count: number): string[] => Array.from({ length: count }, (_, index) => productId(index));
    const issuePaths = (config: object): string[] => {
      const result = parseSectionConfig('product_rail', { title, ...config });
      return result.ok ? [] : result.issues.map((issue) => issue.path);
    };

    it('fields must match the source', () => {
      expect(issuePaths({ source: 'category' })).toContain('categoryId');
      expect(issuePaths({ source: 'category', categoryId })).toEqual([]);
      expect(issuePaths({ source: 'on_sale', categoryId })).toContain('categoryId');
      expect(issuePaths({ source: 'best_sellers', productIds: ids(1) })).toContain('productIds');
      expect(issuePaths({ source: 'picked', productIds: [] })).toContain('productIds');
      expect(issuePaths({ source: 'picked', productIds: [productId(1), productId(1)] })).toContain('productIds');
      expect(issuePaths({ source: 'picked', productIds: ids(RAIL_MAX + 1) })).toContain('productIds');
      expect(issuePaths({ source: 'picked', productIds: ids(RAIL_MAX) })).toEqual([]);
    });

    it('parses a minimal on_sale rail with defaults', () => {
      const result = parseSectionConfig('product_rail', { title, source: 'on_sale' });
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.config).toMatchObject({ seeAll: true, count: SPOTLIGHT_DEFAULT });
    });
  });

  it('lets the new kinds repeat', () => {
    expect(SINGLETON_KINDS).not.toContain('campaign_spotlight');
    expect(SINGLETON_KINDS).not.toContain('product_rail');
  });

  it("rejects unknown kind 'custom_html'", () => {
    expect(parseSectionConfig('custom_html', {}).ok).toBe(false);
  });

  it('imagePublicIds lists banner image and mobileImage', () => {
    const image = (publicId: string) => ({ publicId, width: IMAGE_WIDTH, height: IMAGE_HEIGHT, alt: { ar: 'صورة' } });
    const parsed = parseSectionConfig('banner', {
      title: { ar: 'ك' },
      image: image('img-1'),
      mobileImage: image('img-2'),
      tone: 'spruce',
      layout: 'split',
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(imagePublicIds(parsed.kind, parsed.config)).toEqual(['img-1', 'img-2']);
  });
});
