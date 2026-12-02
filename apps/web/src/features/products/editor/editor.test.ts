import { describe, expect, test } from 'vitest';
import { EMPTY_ATTRIBUTE, EMPTY_TRANSLATION, emptyDraft, toAttributeInputs, toCreateInput } from './draft';
import { combinationsOf, syncMatrix, toVariantsPayload, type EditorOption, type MatrixRow } from './matrix';
import { publishProblems } from './publish';
import { slugify } from './slug';

const SIZES = ['S', 'M', 'L'];
const COLOURS = ['red', 'blue', 'green', 'black'];
const PRICE = '2500';
const STOCK = '7';

const option = (key: string, name: string, values: readonly string[], id?: string): EditorOption => ({
  key,
  id,
  name,
  nameAr: name,
  nameFr: '',
  nameEn: '',
  values: values.map((value) => ({ key: `${key}:${value}`, id: id ? `${id}:${value}` : undefined, value, valueAr: '', valueFr: '', valueEn: '', swatchHex: '' })),
});

const row = (combination: string[], overrides: Partial<MatrixRow> = {}): MatrixRow => ({
  key: combination.join('|'),
  combination,
  enabled: true,
  sku: `SKU-${combination.join('-')}`,
  barcode: '',
  price: PRICE,
  compareAtPrice: '',
  costPrice: '',
  stock: '',
  isActive: true,
  imageId: null,
  ...overrides,
});

const DEFAULTS = { price: PRICE, skuPrefix: 'TS' };

describe('variant matrix', () => {
  test('every combination of the option values, in option order', () => {
    const combos = combinationsOf([option('size', 'Size', SIZES), option('colour', 'Colour', COLOURS)]);
    expect(combos).toHaveLength(SIZES.length * COLOURS.length);
    expect(combos[0]).toEqual(['size:S', 'colour:red']);
    expect(combos.at(-1)).toEqual(['size:L', 'colour:black']);
    expect(combinationsOf([])).toEqual([[]]);
  });

  test('adding an option keeps each variant on the first value of the new option', () => {
    const before = [row(['size:S'], { id: 'v-s' }), row(['size:M'], { id: 'v-m' })];
    const after = syncMatrix([option('size', 'Size', ['S', 'M']), option('colour', 'Colour', ['red', 'blue'])], before, DEFAULTS);
    expect(after.map((entry) => [entry.key, entry.id])).toEqual([
      ['size:S|colour:red', 'v-s'],
      ['size:S|colour:blue', undefined],
      ['size:M|colour:red', 'v-m'],
      ['size:M|colour:blue', undefined],
    ]);
    expect(after.find((entry) => entry.id === 'v-s')?.sku).toBe('SKU-size:S');
    expect(after[1]).toMatchObject({ price: PRICE, enabled: true, sku: '' });
  });

  test('removing an option merges onto the first variant and drops the others', () => {
    const before = [row(['size:S', 'colour:red'], { id: 'v-red' }), row(['size:S', 'colour:blue'], { id: 'v-blue' })];
    const after = syncMatrix([option('size', 'Size', ['S'])], before, DEFAULTS);
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ key: 'size:S', id: 'v-red' });
  });

  test('the payload sends ticked rows only, refs per value, stock only when allowed and filled', () => {
    const options = [option('size', 'Size', ['S', 'M'], 'opt-size')];
    const rows = [row(['size:S'], { id: 'v-s', stock: STOCK }), row(['size:M'], { enabled: false })];
    const withStock = toVariantsPayload(options, rows, { includeStock: true });
    expect(withStock.options).toEqual([
      {
        id: 'opt-size',
        name: 'Size',
        nameAr: 'Size',
        nameFr: null,
        nameEn: null,
        values: [
          { id: 'opt-size:S', ref: 'size:S', value: 'S', valueAr: null, valueFr: null, valueEn: null, swatchHex: null },
          { id: 'opt-size:M', ref: 'size:M', value: 'M', valueAr: null, valueFr: null, valueEn: null, swatchHex: null },
        ],
      },
    ]);
    expect(withStock.variants).toEqual([
      { id: 'v-s', combination: ['size:S'], sku: 'SKU-size:S', price: PRICE, barcode: null, compareAtPrice: null, costPrice: null, isActive: true, imageId: null, position: 0, stock: Number(STOCK) },
    ]);
    expect(toVariantsPayload(options, rows, { includeStock: false }).variants[0]).not.toHaveProperty('stock');
  });
});

describe('publishing', () => {
  test('names what blocks publishing, attributes by their label', () => {
    const copy = { description: 'Add the Arabic description', priced_variant: 'Price an active variant', attribute: 'Fill “{label}”' };
    expect(publishProblems(['description', 'priced_variant', 'attribute:material', 'attribute:unknown'], copy, new Map([['material', 'الخامة']]))).toEqual([
      'Add the Arabic description',
      'Price an active variant',
      'Fill “الخامة”',
      'Fill “unknown”',
    ]);
  });
});

describe('slugs', () => {
  test('Latin, lowercase, hyphenated, without accents', () => {
    expect(slugify('  Robe d’été — Édition 2026!  ')).toBe('robe-d-ete-edition-2026');
    expect(slugify('فستان صيفي')).toBe('');
  });
});

describe('saving the product draft', () => {
  test('a new product is created with every language typed before the first save', () => {
    const draft = emptyDraft();
    draft.translations.ar = { ...EMPTY_TRANSLATION, title: 'قميص', slug: 'qamis' };
    draft.translations.fr = { ...EMPTY_TRANSLATION, title: 'Chemise', slug: 'chemise' };
    expect(toCreateInput(draft).translations).toEqual({
      ar: { title: 'قميص', slug: 'qamis', description: null, shortDescription: null, seoTitle: null, seoDescription: null },
      fr: { title: 'Chemise', slug: 'chemise', description: null, shortDescription: null, seoTitle: null, seoDescription: null },
    });
  });

  test('only attributes the categories offer are sent', () => {
    const attributes = { kept: { ...EMPTY_ATTRIBUTE, textAr: 'قطن' }, dropped: { ...EMPTY_ATTRIBUTE, textAr: 'كتان' } };
    const kinds = new Map([
      ['kept', 'text' as const],
      ['dropped', 'text' as const],
    ]);
    expect(toAttributeInputs(attributes, kinds, new Set(['kept']))).toEqual([{ attributeId: 'kept', textAr: 'قطن' }]);
  });
});
