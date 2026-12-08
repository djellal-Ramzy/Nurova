import type { PublicSection } from '@nuvora/contracts';
import { describe, expect, it } from 'vitest';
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
