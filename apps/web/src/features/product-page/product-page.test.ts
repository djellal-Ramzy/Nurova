import type { PublicProductDetail, PublicVariant } from '@nuvora/contracts';
import { describe, expect, test } from 'vitest';
import { productMetadata, serializeJsonLd } from './metadata';
import { cartLine, initialSelection, resolveVariant, valueState } from './variant-selection';

const QUANTITY = 3;

const variant = (id: string, optionValueIds: string[], available: boolean): PublicVariant => ({
  id,
  sku: id.toUpperCase(),
  title: id,
  price: '2500.00',
  compareAtPrice: null,
  optionValueIds,
  available,
  lowStock: false,
  imageId: null,
});

const PRODUCT: PublicProductDetail = {
  slug: 'chemise',
  canonicalSlug: 'chemise',
  contentLocale: 'ar',
  indexable: true,
  alternates: { ar: 'chemise', fr: 'chemise-fr' },
  title: 'قميص',
  description: 'وصف',
  shortDescription: 'قميص قطني',
  seoTitle: null,
  seoDescription: null,
  brand: null,
  typeName: null,
  available: true,
  options: [
    { name: 'Size', values: [{ id: 's', label: 'S', swatchHex: null }, { id: 'm', label: 'M', swatchHex: null }] },
    { name: 'Colour', values: [{ id: 'red', label: 'Red', swatchHex: '#FF0000' }, { id: 'blue', label: 'Blue', swatchHex: '#0000FF' }] },
  ],
  variants: [variant('s-red', ['s', 'red'], true), variant('s-blue', ['s', 'blue'], false), variant('m-red', ['m', 'red'], true)],
  media: [],
  specifications: [],
  breadcrumbs: [],
  related: [],
  sale: null,
};

describe('variant selection', () => {
  test('starts on the variant in the address, else the first one that can be bought', () => {
    expect(initialSelection(PRODUCT, 'm-red')).toEqual(['m', 'red']);
    expect(initialSelection(PRODUCT, 'unknown')).toEqual(['s', 'red']);
    expect(initialSelection({ ...PRODUCT, variants: [variant('s-blue', ['s', 'blue'], false)] }, null)).toEqual(['s', 'blue']);
  });

  test('resolves the variant of a full selection only', () => {
    expect(resolveVariant(PRODUCT, ['m', 'red'])?.id).toBe('m-red');
    expect(resolveVariant(PRODUCT, ['m', 'blue'])).toBeNull();
    expect(resolveVariant(PRODUCT, ['m', null])).toBeNull();
  });

  test('marks values that do not exist with the rest of the selection, and sold-out ones', () => {
    expect(valueState(PRODUCT, ['m', 'red'], 1, 'blue')).toBe('missing');
    expect(valueState(PRODUCT, ['s', 'red'], 1, 'blue')).toBe('soldOut');
    expect(valueState(PRODUCT, ['s', 'red'], 0, 'm')).toBe('available');
  });

  test('a product without options has its single variant', () => {
    const single = { ...PRODUCT, options: [], variants: [variant('only', [], true)] };
    expect(resolveVariant(single, initialSelection(single, null))?.id).toBe('only');
  });

  test('adds exactly the selected variant', () => {
    const selected = resolveVariant(PRODUCT, ['m', 'red']);
    expect(selected && cartLine(selected, QUANTITY)).toEqual({ variantId: 'm-red', quantity: QUANTITY });
  });
});

describe('product metadata', () => {
  test('lists only the existing languages, canonical on the language’s own slug', () => {
    const meta = productMetadata(PRODUCT, 'fr', 'https://nuvora.dz');
    expect(meta.alternates).toEqual({ canonical: '/fr/p/chemise-fr', languages: { ar: '/ar/p/chemise', fr: '/fr/p/chemise-fr' } });
    expect(meta.robots).toBeUndefined();
  });

  test('a language shown with the Arabic fallback is not indexed', () => {
    const meta = productMetadata({ ...PRODUCT, contentLocale: 'ar', indexable: false, alternates: { ar: 'chemise' } }, 'en', 'https://nuvora.dz');
    expect(meta.robots).toEqual({ index: false, follow: true });
    expect(meta.title).toBe('قميص');
    expect(meta.description).toBe('قميص قطني');
  });
});

describe('structured data', () => {
  test('cannot close its script tag', () => {
    const text = serializeJsonLd({ name: '</script><script>alert(1)</script>' });
    expect(text).not.toContain('<');
    expect(JSON.parse(text)).toEqual({ name: '</script><script>alert(1)</script>' });
  });
});
