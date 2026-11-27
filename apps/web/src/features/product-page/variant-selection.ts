import type { PublicProductDetail, PublicVariant } from '@nuvora/contracts';

/** One chosen value id per option, in option order; null while an option is not chosen. */
export type Selection = (string | null)[];

export type ValueState = 'available' | 'soldOut' | 'missing';

/** The option value of `variant` for the option at `index`. */
const valueOf = (product: PublicProductDetail, variant: PublicVariant, index: number): string | null =>
  product.options[index]?.values.find((value) => variant.optionValueIds.includes(value.id))?.id ?? null;

const selectionOf = (product: PublicProductDetail, variant: PublicVariant): Selection => product.options.map((_, index) => valueOf(product, variant, index));

/** The variant named in the address, else the first that can be bought, else the first. */
export const initialSelection = (product: PublicProductDetail, variantId: string | null): Selection => {
  const named = product.variants.find((candidate) => candidate.id === variantId);
  const chosen = named ?? product.variants.find((candidate) => candidate.available) ?? product.variants[0];
  return chosen ? selectionOf(product, chosen) : product.options.map(() => null);
};

/** The variant matching every chosen value; null until each option has a value, or when no variant has them. */
export const resolveVariant = (product: PublicProductDetail, selection: Selection): PublicVariant | null => {
  if (selection.some((value) => value === null)) return null;
  return product.variants.find((candidate) => product.options.every((_, index) => valueOf(product, candidate, index) === selection[index])) ?? null;
};

/**
 * What choosing `valueId` for option `index` would give with the other
 * choices kept: a variant to buy, a sold-out one, or no variant at all.
 */
export const valueState = (product: PublicProductDetail, selection: Selection, index: number, valueId: string): ValueState => {
  const next = selection.map((value, position) => (position === index ? valueId : value));
  const matches = product.variants.filter((candidate) =>
    next.every((value, position) => value === null || valueOf(product, candidate, position) === value),
  );
  if (matches.length === 0) return 'missing';
  return matches.some((candidate) => candidate.available) ? 'available' : 'soldOut';
};

/** Choosing a value; if the others no longer form a variant, they move to the first that does. */
export const choose = (product: PublicProductDetail, selection: Selection, index: number, valueId: string): Selection => {
  const next = selection.map((value, position) => (position === index ? valueId : value));
  if (resolveVariant(product, next)) return next;
  const fallback =
    product.variants.find((candidate) => valueOf(product, candidate, index) === valueId && candidate.available) ??
    product.variants.find((candidate) => valueOf(product, candidate, index) === valueId);
  return fallback ? selectionOf(product, fallback) : next;
};

/** POST /api/cart/items body: always the resolved variant, never a guess. */
export const cartLine = (variant: PublicVariant, quantity: number): { variantId: string; quantity: number } => ({ variantId: variant.id, quantity });
