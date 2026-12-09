import type { PublicSection } from '@nuvora/contracts';
import { describe, expect, it } from 'vitest';
import { NEW_ARRIVALS_PATH, railQuery, rowLayout, seeAllHref, type ProductRailSectionData } from './merchandising';
import { ctaVisible, groupSections, hrefFor, needsHiddenHeading, sectionAnchor, visibleSections } from './home-layout';

const cta = { label: 'Go', href: '/shop' };
const ARRIVALS = 10;

const hero: PublicSection = { id: 'h', kind: 'hero', eyebrow: null, title: 'T', lead: 'L', primaryCta: cta, secondaryCta: null, image: null };
const steps: PublicSection = { id: 's', kind: 'steps', title: 'Steps', items: [] };
const categories: PublicSection = { id: 'c', kind: 'categories', title: 'Cats' };
const arrivals: PublicSection = { id: 'n', kind: 'new_arrivals', title: 'New', count: ARRIVALS };
const tile = { source: 'category' as const, label: 'Clothes', note: null, href: '/shop/c/clothes', image: null };
const collections: PublicSection = { id: 'k', kind: 'collections', title: 'Cols', items: [tile] };
const emptyCollections: PublicSection = { id: 'e', kind: 'collections', title: 'Gone', items: [] };
const promises: PublicSection = { id: 'p', kind: 'promises', title: 'Promises', items: [] };
const help: PublicSection = { id: 'x', kind: 'help_cta', title: 'Help', body: 'B', primaryCta: cta, secondaryCta: null };

describe('home layout', () => {
  it('visibleKinds drops catalogue kinds when the store is closed', () => {
    const all = [hero, collections, categories, arrivals, steps];
    expect(visibleSections(all, false).map((section) => section.kind)).toEqual(['hero', 'steps']);
    expect(visibleSections(all, true)).toHaveLength(all.length);
  });

  it('drops collections whose tiles all disappeared', () => {
    expect(visibleSections([emptyCollections, collections, steps], true)).toEqual([collections, steps]);
  });

  it('needsHiddenHeading is true without a hero', () => {
    expect(needsHiddenHeading([steps, help])).toBe(true);
    expect(needsHiddenHeading([hero, steps])).toBe(false);
  });

  it('section anchor id is how-it-works for steps', () => {
    expect(sectionAnchor(steps)).toBe('how-it-works');
    expect(sectionAnchor(help)).toBe('section-x');
  });

  it('localizes site paths and leaves anchors and full URLs alone', () => {
    expect(hrefFor('fr', '/shop')).toBe('/fr/shop');
    expect(hrefFor('ar', '#how-it-works')).toBe('#how-it-works');
    expect(hrefFor('en', 'https://example.com/a')).toBe('https://example.com/a');
  });

  it('hides links into the catalogue while the store is closed', () => {
    expect(ctaVisible('/shop', false)).toBe(false);
    expect(ctaVisible('/shop/c/phones', false)).toBe(false);
    expect(ctaVisible('/faq', false)).toBe(true);
    expect(ctaVisible('/shop', true)).toBe(true);
  });

  it('groups the sections after a hero into one overlapping run', () => {
    expect(groupSections([hero, steps, help])).toEqual([
      { type: 'hero', section: hero, overlapped: true },
      { type: 'run', sections: [steps, help], overHero: true },
    ]);
    expect(groupSections([steps, hero])).toEqual([
      { type: 'run', sections: [steps], overHero: false },
      { type: 'hero', section: hero, overlapped: false },
    ]);
    expect(groupSections([hero, promises])).toEqual([
      { type: 'hero', section: hero, overlapped: false },
      { type: 'run', sections: [promises], overHero: false },
    ]);
  });
});

const RAIL_COUNT = 8;
const GRID_MAX = 3;
const ROW_MIN = 4;
const rail = (overrides: Partial<ProductRailSectionData>): ProductRailSectionData => ({
  id: 'r',
  kind: 'product_rail',
  title: 'Rail',
  source: 'best_sellers',
  count: RAIL_COUNT,
  seeAll: true,
  categorySlug: null,
  productIds: [],
  ...overrides,
});
const spotlight: PublicSection = {
  id: 'sp',
  kind: 'campaign_spotlight',
  title: 'Sale',
  count: RAIL_COUNT,
  campaign: { slug: 'eid', title: 'Eid', bannerUrl: null, startsAt: '2026-01-01T00:00:00Z', endsAt: '2027-01-01T00:00:00Z', showCountdown: true },
};

describe('merchandising rows', () => {
  it('railQuery per source', () => {
    const base = { locale: 'ar', inStock: true, pageSize: RAIL_COUNT };
    expect(railQuery(rail({ source: 'best_sellers' }), 'ar')).toEqual({ ...base, sort: 'best_selling' });
    expect(railQuery(rail({ source: 'on_sale' }), 'ar')).toEqual({ ...base, onSale: true });
    expect(railQuery(rail({ source: 'category', categorySlug: 'phones' }), 'ar')).toEqual({ ...base, category: 'phones' });
    expect(railQuery(rail({ source: 'picked', productIds: ['a', 'b'] }), 'ar')).toEqual({ locale: 'ar', inStock: true, pageSize: 2, ids: ['a', 'b'] });
  });

  it('railQuery is null for a category rail without a slug and a picked rail without products', () => {
    expect(railQuery(rail({ source: 'category', categorySlug: null }), 'ar')).toBeNull();
    expect(railQuery(rail({ source: 'picked', productIds: [] }), 'ar')).toBeNull();
  });

  it('see-all link per source and switch; it opens the rail order (rails without a sort are newest first)', () => {
    expect(seeAllHref(rail({ source: 'best_sellers' }), 'en')).toBe('/en/shop');
    expect(seeAllHref(rail({ source: 'on_sale' }), 'en')).toBe('/en/shop?onSale=1&sort=newest');
    expect(seeAllHref(rail({ source: 'category', categorySlug: 'phones' }), 'fr')).toBe('/fr/shop/c/phones?sort=newest');
    expect(seeAllHref(rail({ source: 'picked', productIds: ['a'] }), 'en')).toBeNull();
    expect(seeAllHref(rail({ seeAll: false }), 'en')).toBeNull();
  });

  it('new arrivals see-all opens the shop newest first, not the best-sellers default', () => {
    expect(NEW_ARRIVALS_PATH).toBe('/shop?sort=newest');
  });

  it('row layout by product count', () => {
    expect(rowLayout(0)).toBe('hidden');
    expect(rowLayout(1)).toBe('grid');
    expect(rowLayout(GRID_MAX)).toBe('grid');
    expect(rowLayout(ROW_MIN)).toBe('row');
  });

  it('closed store hides the new kinds', () => {
    const open = [rail({}), spotlight, steps];
    expect(visibleSections(open, false).map((section) => section.kind)).toEqual(['steps']);
    expect(visibleSections(open, true)).toHaveLength(open.length);
  });
});
