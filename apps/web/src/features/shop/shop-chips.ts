import type { PublicFacets } from '@nuvora/contracts';
import type { Locale } from '@/i18n/config';
import { fill, formatPrice } from '@/i18n/format';
import { DEFAULT_SHOP_PARAMS, shopSearch, type ShopParams } from './shop-params';

export type ShopChip = { key: string; label: string; href: string };

/** Chip wording; the price texts carry `{amount}` or `{min}`/`{max}` placeholders. */
export type ShopChipCopy = {
  locale: Locale;
  inStock: string;
  onSale: string;
  priceUnder: string;
  priceFrom: string;
  priceBetween: string;
};

const QUOTE_OPEN = '\u201C';
const QUOTE_CLOSE = '\u201D';
const FIRST_PAGE = 1;

/** The part after the first colon of "name:value". */
const valueOf = (pair: string): string => pair.slice(pair.indexOf(':') + 1);
const nameOf = (pair: string): string => pair.slice(0, pair.indexOf(':'));

const attributeLabel = (facets: PublicFacets, pair: string): string => {
  const attribute = facets.attributes.find((entry) => entry.code === nameOf(pair));
  const option = attribute?.options.find((entry) => entry.code === valueOf(pair));
  // A yes/no attribute has an empty option label: show the attribute's own.
  return option?.label || attribute?.label || valueOf(pair);
};

// Variant option keys are lowercase and trimmed, like the API matches them.
const optionLabel = (facets: PublicFacets, pair: string): string => {
  const name = nameOf(pair).trim().toLowerCase();
  const code = valueOf(pair).trim().toLowerCase();
  return facets.variantOptions.find((entry) => entry.name === name)?.values.find((entry) => entry.code === code)?.label || valueOf(pair);
};

const priceLabel = (params: ShopParams, copy: ShopChipCopy): string | null => {
  const { locale, priceUnder, priceFrom, priceBetween } = copy;
  const min = params.priceMin ? formatPrice(locale, Number(params.priceMin)) : '';
  const max = params.priceMax ? formatPrice(locale, Number(params.priceMax)) : '';
  if (min && max) return fill(priceBetween, { min, max });
  if (max) return fill(priceUnder, { amount: max });
  if (min) return fill(priceFrom, { amount: min });
  return null;
};

/** One removable chip per chosen filter; its link is the address without that choice, back on page 1. */
export const shopChips = (params: ShopParams, facets: PublicFacets, basePath: string, copy: ShopChipCopy): ShopChip[] => {
  const without = (change: Partial<ShopParams>): string => `${basePath}${shopSearch({ ...params, ...change, page: FIRST_PAGE })}`;
  const price = priceLabel(params, copy);
  const chips: (ShopChip | null)[] = [
    params.q ? { key: 'q', label: `${QUOTE_OPEN}${params.q}${QUOTE_CLOSE}`, href: without({ q: '' }) } : null,
    price ? { key: 'price', label: price, href: without({ priceMin: '', priceMax: '' }) } : null,
    params.inStock ? { key: 'inStock', label: copy.inStock, href: without({ inStock: false }) } : null,
    params.onSale ? { key: 'onSale', label: copy.onSale, href: without({ onSale: false }) } : null,
    ...params.filters.map((pair) => ({ key: `filter:${pair}`, label: attributeLabel(facets, pair), href: without({ filters: params.filters.filter((entry) => entry !== pair) }) })),
    ...params.options.map((pair) => ({ key: `option:${pair}`, label: optionLabel(facets, pair), href: without({ options: params.options.filter((entry) => entry !== pair) }) })),
  ];
  return chips.filter((chip): chip is ShopChip => chip !== null);
};

/** The address with every filter cleared; only the order stays. */
export const clearAllHref = (params: ShopParams, basePath: string): string => `${basePath}${shopSearch({ ...DEFAULT_SHOP_PARAMS, sort: params.sort })}`;
