import type { AdminProduct, AttributeKind, ProductTranslationFields } from '@nuvora/contracts';
import { CONTENT_LOCALES, type ContentLocale } from '@nuvora/validation';
import type { AttributeValueInput, CreateProductInput, ProductPatch, TranslationInput } from './api';
import { fromProduct, type EditorOption, type MatrixRow } from './matrix';

export type TranslationDraft = { title: string; slug: string; description: string; shortDescription: string; seoTitle: string; seoDescription: string };

/** An attribute value while edited; only the fields of its kind are sent. */
export type AttributeDraft = { textAr: string; textFr: string; textEn: string; number: string; boolean: '' | 'true' | 'false'; optionIds: string[] };

export type ProductDraft = {
  translations: Record<ContentLocale, TranslationDraft | null>;
  typeName: string;
  brand: string;
  /** Comma-separated while edited. */
  tags: string;
  categories: { id: string; isPrimary: boolean }[];
  related: { id: string; title: string }[];
  options: EditorOption[];
  rows: MatrixRow[];
  attributes: Record<string, AttributeDraft>;
};

export const EMPTY_TRANSLATION: TranslationDraft = { title: '', slug: '', description: '', shortDescription: '', seoTitle: '', seoDescription: '' };

export const EMPTY_ATTRIBUTE: AttributeDraft = { textAr: '', textFr: '', textEn: '', number: '', boolean: '', optionIds: [] };

/** A new product: Arabic texts, and the single (default) variant row. */
export const emptyDraft = (): ProductDraft => ({
  translations: { ar: { ...EMPTY_TRANSLATION }, fr: null, en: null },
  typeName: '',
  brand: '',
  tags: '',
  categories: [],
  related: [],
  options: [],
  rows: [],
  attributes: {},
});

const booleanDraft = (value: boolean | null): AttributeDraft['boolean'] => {
  if (value === null) return '';
  return value ? 'true' : 'false';
};

const toDraft = (fields: ProductTranslationFields): TranslationDraft => ({
  title: fields.title,
  slug: fields.slug,
  description: fields.description ?? '',
  shortDescription: fields.shortDescription ?? '',
  seoTitle: fields.seoTitle ?? '',
  seoDescription: fields.seoDescription ?? '',
});

export const draftFromProduct = (product: AdminProduct): ProductDraft => {
  const { options, rows } = fromProduct(product);
  return {
    translations: {
      ar: toDraft(product.translations.ar),
      fr: product.translations.fr ? toDraft(product.translations.fr) : null,
      en: product.translations.en ? toDraft(product.translations.en) : null,
    },
    typeName: product.typeName ?? '',
    brand: product.brand ?? '',
    tags: product.tags.join(', '),
    categories: product.categories.map((category) => ({ id: category.id, isPrimary: category.isPrimary })),
    related: product.related.map((item) => ({ id: item.id, title: item.title })),
    options,
    rows,
    attributes: Object.fromEntries(
      product.attributeValues.map((value) => [
        value.attributeId,
        {
          textAr: value.textAr ?? '',
          textFr: value.textFr ?? '',
          textEn: value.textEn ?? '',
          number: value.number ?? '',
          boolean: booleanDraft(value.boolean),
          optionIds: value.optionIds,
        } satisfies AttributeDraft,
      ]),
    ),
  };
};

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Which parts differ from the saved product, so Save sends only those. */
export const changedSections = (draft: ProductDraft, saved: ProductDraft) => ({
  translations: CONTENT_LOCALES.filter((locale) => !same(draft.translations[locale], saved.translations[locale])),
  organization: !same(
    [draft.typeName, draft.brand, draft.tags, draft.categories, draft.related],
    [saved.typeName, saved.brand, saved.tags, saved.categories, saved.related],
  ),
  matrix: !same([draft.options, draft.rows], [saved.options, saved.rows]),
  attributes: !same(draft.attributes, saved.attributes),
});

export const isDirty = (draft: ProductDraft, saved: ProductDraft): boolean => {
  const changed = changedSections(draft, saved);
  return changed.translations.length > 0 || changed.organization || changed.matrix || changed.attributes;
};

const optional = (value: string): string | null => (value.trim() ? value.trim() : null);

export const toTranslationInput = (draft: TranslationDraft): TranslationInput => ({
  title: draft.title.trim(),
  slug: draft.slug.trim(),
  description: optional(draft.description),
  shortDescription: optional(draft.shortDescription),
  seoTitle: optional(draft.seoTitle),
  seoDescription: optional(draft.seoDescription),
});

export const toProductPatch = (draft: ProductDraft): ProductPatch => ({
  typeName: optional(draft.typeName),
  brand: optional(draft.brand),
  tags: [
    ...new Set(
      draft.tags
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
    ),
  ],
  categories: draft.categories,
  related: draft.related.map((item) => item.id),
});

/** POST /api/products body: Arabic and every other language already typed, never copied. */
export const toCreateInput = (draft: ProductDraft): CreateProductInput => {
  const patch = toProductPatch(draft);
  const optional = Object.fromEntries(
    (['fr', 'en'] as const).flatMap((locale) => {
      const fields = draft.translations[locale];
      return fields ? [[locale, toTranslationInput(fields)]] : [];
    }),
  );
  return {
    translations: { ar: toTranslationInput(draft.translations.ar ?? EMPTY_TRANSLATION), ...optional },
    typeName: patch.typeName,
    brand: patch.brand,
  };
};

/**
 * The values worth sending: a value left empty is no value, and only
 * attributes the product's categories offer (a category change drops the others).
 */
export const toAttributeInputs = (
  attributes: Readonly<Record<string, AttributeDraft>>,
  kinds: ReadonlyMap<string, AttributeKind>,
  offered: ReadonlySet<string>,
): AttributeValueInput[] =>
  Object.entries(attributes)
    .filter(([attributeId]) => offered.has(attributeId))
    .flatMap(([attributeId, value]): AttributeValueInput[] => {
    const kind = kinds.get(attributeId);
    if (kind === 'text') {
      if (!value.textAr.trim()) return [];
      const text = { textAr: value.textAr.trim(), textFr: optional(value.textFr) ?? undefined, textEn: optional(value.textEn) ?? undefined };
      return [{ attributeId, ...text }];
    }
    if (kind === 'number') {
      const parsed = Number(value.number);
      return value.number.trim() && Number.isFinite(parsed) ? [{ attributeId, number: parsed }] : [];
    }
    if (kind === 'boolean') return value.boolean ? [{ attributeId, boolean: value.boolean === 'true' }] : [];
    if (kind === 'select' || kind === 'multiselect') return value.optionIds.length > 0 ? [{ attributeId, optionIds: value.optionIds }] : [];
    return [];
  });
