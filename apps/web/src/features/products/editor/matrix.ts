import type { AdminProduct } from '@nuvora/contracts';

/** An option value being edited; `key` is its id once saved, a temporary key before. */
export type EditorValue = {
  key: string;
  id?: string;
  value: string;
  valueAr: string;
  valueFr: string;
  valueEn: string;
  swatchHex: string;
};

export type EditorOption = {
  key: string;
  id?: string;
  /** Technical name ("Size"). */
  name: string;
  nameAr: string;
  nameFr: string;
  nameEn: string;
  values: EditorValue[];
};

/** One combination of the matrix. Text fields stay strings while edited. */
export type MatrixRow = {
  /** The combination's value keys joined: identifies the row. */
  key: string;
  /** Value keys, one per option, in option order. */
  combination: string[];
  /** The variant this row keeps (its id, SKU, stock and image survive). */
  id?: string;
  /** Unticked rows are not created (or are removed). */
  enabled: boolean;
  sku: string;
  barcode: string;
  price: string;
  compareAtPrice: string;
  costPrice: string;
  /** New on-hand quantity; '' leaves the stock as it is. */
  stock: string;
  isActive: boolean;
  imageId: string | null;
};

export type MatrixDefaults = { price: string; skuPrefix: string };

const KEY_SEPARATOR = '|';

export const rowKeyOf = (combination: readonly string[]): string => combination.join(KEY_SEPARATOR);

/** Every combination of the options' values, in option order; no option gives the single empty combination. */
export const combinationsOf = (options: readonly EditorOption[]): string[][] =>
  options.reduce<string[][]>(
    (combinations, option) => combinations.flatMap((combination) => option.values.map((value) => [...combination, value.key])),
    [[]],
  );

/**
 * The matrix after the options changed. A combination keeps the row it
 * already had; otherwise it inherits an earlier row whose remaining values
 * it contains and whose new values are each option's first value (adding
 * an option keeps every variant on that option's first value; removing one
 * merges variants onto the first of them). Anything else starts blank.
 */
export const syncMatrix = (options: readonly EditorOption[], previous: readonly MatrixRow[], defaults: MatrixDefaults): MatrixRow[] => {
  const liveValues = new Set(options.flatMap((option) => option.values.map((value) => value.key)));
  const firstValues = new Set(options.flatMap((option) => (option.values[0] ? [option.values[0].key] : [])));
  const combinations = combinationsOf(options);
  const byKey = new Map(previous.map((entry) => [entry.key, entry]));
  const exact = combinations.map((combination) => byKey.get(rowKeyOf(combination)));
  const used = new Set<MatrixRow>(exact.filter((entry): entry is MatrixRow => entry !== undefined));

  const inherits = (candidate: MatrixRow, combination: readonly string[]): boolean => {
    const kept = candidate.combination.filter((valueKey) => liveValues.has(valueKey));
    const added = combination.filter((valueKey) => !candidate.combination.includes(valueKey));
    return kept.every((valueKey) => combination.includes(valueKey)) && added.every((valueKey) => firstValues.has(valueKey));
  };

  return combinations.map((combination, index) => {
    const key = rowKeyOf(combination);
    const match = exact[index] ?? previous.find((candidate) => !used.has(candidate) && inherits(candidate, combination));
    if (match) {
      used.add(match);
      return { ...match, key, combination };
    }
    return {
      key,
      combination,
      enabled: true,
      sku: '',
      barcode: '',
      price: defaults.price,
      compareAtPrice: '',
      costPrice: '',
      stock: '',
      isActive: true,
      imageId: null,
    };
  });
};

const orNull = (value: string): string | null => (value.trim() ? value.trim() : null);

/** PUT /api/products/:id/variants body: options with their values, then the ticked rows. */
export const toVariantsPayload = (options: readonly EditorOption[], rows: readonly MatrixRow[], settings: { includeStock: boolean }) => ({
  options: options.map((option) => ({
    ...(option.id ? { id: option.id } : {}),
    name: option.name.trim(),
    nameAr: option.nameAr.trim(),
    nameFr: orNull(option.nameFr),
    nameEn: orNull(option.nameEn),
    values: option.values.map((value) => ({
      ...(value.id ? { id: value.id } : {}),
      ref: value.key,
      value: value.value.trim(),
      valueAr: orNull(value.valueAr),
      valueFr: orNull(value.valueFr),
      valueEn: orNull(value.valueEn),
      swatchHex: orNull(value.swatchHex),
    })),
  })),
  variants: rows
    .filter((entry) => entry.enabled)
    .map((entry, position) => ({
      ...(entry.id ? { id: entry.id } : {}),
      combination: entry.combination,
      sku: entry.sku.trim(),
      price: entry.price.trim(),
      barcode: orNull(entry.barcode),
      compareAtPrice: orNull(entry.compareAtPrice),
      costPrice: orNull(entry.costPrice),
      isActive: entry.isActive,
      imageId: entry.imageId,
      position,
      ...(settings.includeStock && entry.stock.trim() ? { stock: Number(entry.stock.trim()) } : {}),
    })),
});

/** The editor's options and matrix for a saved product (keys are the saved ids). */
export const fromProduct = (product: AdminProduct): { options: EditorOption[]; rows: MatrixRow[] } => {
  const options: EditorOption[] = product.options.map((option) => ({
    key: option.id,
    id: option.id,
    name: option.name,
    nameAr: option.nameAr ?? '',
    nameFr: option.nameFr ?? '',
    nameEn: option.nameEn ?? '',
    values: option.values.map((value) => ({
      key: value.id,
      id: value.id,
      value: value.value,
      valueAr: value.valueAr ?? '',
      valueFr: value.valueFr ?? '',
      valueEn: value.valueEn ?? '',
      swatchHex: value.swatchHex ?? '',
    })),
  }));
  const rows: MatrixRow[] = product.variants.map((variant) => {
    const combination = options.flatMap((option) => option.values.filter((value) => variant.optionValueIds.includes(value.key)).map((value) => value.key));
    return {
      key: rowKeyOf(combination),
      combination,
      id: variant.id,
      enabled: true,
      sku: variant.sku,
      barcode: variant.barcode ?? '',
      price: variant.price,
      compareAtPrice: variant.compareAtPrice ?? '',
      costPrice: variant.costPrice ?? '',
      stock: '',
      isActive: variant.isActive,
      imageId: variant.imageId,
    };
  });
  return { options, rows };
};
