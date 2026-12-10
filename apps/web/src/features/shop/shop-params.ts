import { PUBLIC_PRODUCT_SORTS, type PublicProductSort } from '@nuvora/contracts';
import type { ContentLocale } from '@nuvora/validation';

/** The shop's filters as they live in the address bar (shareable, indexable). */
export type ShopParams = {
  q: string;
  sort: PublicProductSort;
  /** Kept as typed until sent; '' when unset or not a number. */
  priceMin: string;
  priceMax: string;
  inStock: boolean;
  onSale: boolean;
  page: number;
  /** "attribute:value" pairs. */
  filters: string[];
  /** "option:value" pairs of a variant option (size, colour). */
  options: string[];
};

export type RawSearchParams = Readonly<Record<string, string | string[] | undefined>>;

const DEFAULT_SORT: PublicProductSort = 'best_selling';
const MAX_QUERY_LENGTH = 100;

// A price: digits with an optional decimal part. Matches "1500", "1500.5"; rejects "abc", "-3", "1,5".
// https://regex101.com/?flavor=javascript&regex=%5E%5Cd%2B%28%5C.%5Cd%2B%29%3F%24&flags=gm&testString=1500%0A1500.5%0Aabc%0A-3%0A1%2C5
const PRICE = /^\d+(\.\d+)?$/;

// A page number: a positive integer without leading zeros. Matches "1", "12"; rejects "0", "-3", "1.5".
// https://regex101.com/?flavor=javascript&regex=%5E%5B1-9%5D%5Cd*%24&flags=gm&testString=1%0A12%0A0%0A-3%0A1.5
const PAGE = /^[1-9]\d*$/;

// One attribute filter "code:value" as the API accepts it. Matches "material:cotton", "washable:true"; rejects "bad filter", "Material:x".
// https://regex101.com/?flavor=javascript&regex=%5E%5Ba-z%5D%5Ba-z0-9_%5D%7B0%2C49%7D%3A%5Ba-z0-9_%5D%7B1%2C50%7D%24&flags=gm&testString=material%3Acotton%0Awashable%3Atrue%0Abad%20filter%0AMaterial%3Ax
const FILTER = /^[a-z][a-z0-9_]{0,49}:[a-z0-9_]{1,50}$/;

// One variant-option filter "name:value": a name without a colon, a colon, a value; case and spaces are ignored when matching.
// Matches "size:m", "Color:Noir"; rejects "size", ":m".
// https://regex101.com/?flavor=javascript&regex=%5E%5B%5E%3A%5D%7B1%2C50%7D%3A.%7B1%2C50%7D%24&flags=gm&testString=size%3Am%0AColor%3ANoir%0Asize%0A%3Am
const OPTION = /^[^:]{1,50}:.{1,50}$/;

/** A price as the address accepts it (see PRICE). */
export const isPriceText = (value: string): boolean => PRICE.test(value);

const first = (value: string | string[] | undefined): string => (Array.isArray(value) ? (value[0] ?? '') : (value ?? '')).trim();
const all = (value: string | string[] | undefined): string[] => {
  if (Array.isArray(value)) return value;
  return value ? [value] : [];
};

const isSort = (value: string): value is PublicProductSort => PUBLIC_PRODUCT_SORTS.some((sort) => sort === value);

export const DEFAULT_SHOP_PARAMS: ShopParams = {
  q: '',
  sort: DEFAULT_SORT,
  priceMin: '',
  priceMax: '',
  inStock: false,
  onSale: false,
  page: 1,
  filters: [],
  options: [],
};

export const parseShopParams = (raw: RawSearchParams): ShopParams => {
  const sort = first(raw.sort);
  const page = first(raw.page);
  const priceMin = first(raw.priceMin);
  const priceMax = first(raw.priceMax);
  return {
    q: first(raw.q).slice(0, MAX_QUERY_LENGTH),
    sort: isSort(sort) ? sort : DEFAULT_SORT,
    priceMin: PRICE.test(priceMin) ? priceMin : '',
    priceMax: PRICE.test(priceMax) ? priceMax : '',
    inStock: first(raw.inStock) === '1',
    onSale: first(raw.onSale) === '1',
    page: PAGE.test(page) ? Number(page) : 1,
    filters: [...new Set(all(raw.filter).filter((filter) => FILTER.test(filter)))],
    options: [...new Set(all(raw.option).filter((option) => OPTION.test(option)))],
  };
};

/** The address query for these filters ("" when everything is at its default). */
export const shopSearch = (params: ShopParams): string => {
  const search = new URLSearchParams();
  if (params.q) search.set('q', params.q);
  if (params.sort !== DEFAULT_SORT) search.set('sort', params.sort);
  if (params.priceMin) search.set('priceMin', params.priceMin);
  if (params.priceMax) search.set('priceMax', params.priceMax);
  if (params.inStock) search.set('inStock', '1');
  if (params.onSale) search.set('onSale', '1');
  if (params.page > 1) search.set('page', String(params.page));
  params.filters.forEach((filter) => search.append('filter', filter));
  params.options.forEach((option) => search.append('option', option));
  const text = search.toString();
  return text ? `?${text}` : '';
};

/** GET /api/catalog/products parameters. */
export const toCatalogQuery = (params: ShopParams, locale: ContentLocale, category?: string, campaign?: string) => ({
  locale,
  ...(category ? { category } : {}),
  ...(campaign ? { campaign } : {}),
  ...(params.q ? { q: params.q } : {}),
  ...(params.priceMin ? { priceMin: Number(params.priceMin) } : {}),
  ...(params.priceMax ? { priceMax: Number(params.priceMax) } : {}),
  ...(params.inStock ? { inStock: true } : {}),
  ...(params.onSale ? { onSale: true } : {}),
  sort: params.sort,
  page: params.page,
  ...(params.filters.length > 0 ? { filter: params.filters } : {}),
  ...(params.options.length > 0 ? { option: params.options } : {}),
});

type CatalogQuery = ReturnType<typeof toCatalogQuery>;

/** GET /api/catalog/facets parameters: the product filters without order or page. */
export const toFacetsQuery = (params: ShopParams, locale: ContentLocale, category?: string, campaign?: string): Omit<CatalogQuery, 'sort' | 'page'> => {
  const query: Partial<CatalogQuery> = toCatalogQuery(params, locale, category, campaign);
  delete query.sort;
  delete query.page;
  return query as Omit<CatalogQuery, 'sort' | 'page'>;
};
