import type { PublicCampaign, PublicCategoryNode, PublicCategoryPage, PublicFacets, PublicProductDetail, PublicProductsPage } from '@nuvora/contracts';
import type { ContentLocale } from '@nuvora/validation';
import { cacheLife } from 'next/cache';
import { API_PREFIX, siteConfig } from '@/config/site';

export type QueryValue = string | number | boolean | readonly string[] | undefined;

const NOT_FOUND = 404;

export type Query = Readonly<Record<string, QueryValue>>;

export const EMPTY_PAGE: PublicProductsPage = { items: [], total: 0, page: 1, pageSize: 0 };
export const EMPTY_FACETS: PublicFacets = { total: 0, price: null, categories: [], attributes: [], variantOptions: [], inStock: 0, onSale: 0 };

/** `<API>/api<path>?query`; arrays become repeated parameters (filter=a&filter=b). */
const catalogUrl = (path: string, query: Readonly<Record<string, QueryValue>>): string => {
  const url = new URL(`${API_PREFIX}${path}`, siteConfig.apiUrl);
  Object.entries(query).forEach(([key, value]) => {
    if (value === undefined || value === '') return;
    // The only object a value can be is a list of strings.
    const values: readonly string[] = typeof value === 'object' ? value : [String(value)];
    values.forEach((entry) => url.searchParams.append(key, entry));
  });
  return url.toString();
};

/** One uncached request to the public catalogue. Null on 404. */
const requestCatalog = async <T>(path: string, query: Query): Promise<T | null> => {
  const response = await fetch(catalogUrl(path, query), { headers: { accept: 'application/json' } });
  if (response.status === NOT_FOUND) return null;
  if (!response.ok) throw new Error(`The catalogue answered HTTP ${response.status}`);
  return (await response.json()) as T;
};

/**
 * Reads the public catalogue from the server, cached briefly like the API's
 * own Cache-Control (a published change shows within a minute). Null on 404.
 */
const readCatalog = async <T>(path: string, query: Query): Promise<T | null> => {
  'use cache';
  cacheLife('minutes');
  return requestCatalog<T>(path, query);
};

/** The shop page's products and filter counts, one cache entry per address. */
export const fetchShopListing = async (products: Query, facets: Query): Promise<{ page: PublicProductsPage; facets: PublicFacets }> => {
  'use cache';
  cacheLife('minutes');
  const [page, counts] = await Promise.all([requestCatalog<PublicProductsPage>('/catalog/products', products), requestCatalog<PublicFacets>('/catalog/facets', facets)]);
  return { page: page ?? EMPTY_PAGE, facets: counts ?? EMPTY_FACETS };
};

export const fetchProducts = async (query: Readonly<Record<string, QueryValue>>): Promise<PublicProductsPage> =>
  (await readCatalog<PublicProductsPage>('/catalog/products', query)) ?? EMPTY_PAGE;

export const fetchProduct = (slug: string, locale: ContentLocale): Promise<PublicProductDetail | null> =>
  readCatalog<PublicProductDetail>(`/catalog/products/${encodeURIComponent(slug)}`, { locale });

export const fetchCategories = async (locale: ContentLocale): Promise<PublicCategoryNode[]> =>
  (await readCatalog<PublicCategoryNode[]>('/catalog/categories', { locale })) ?? [];

export const fetchCategory = (slug: string, locale: ContentLocale): Promise<PublicCategoryPage | null> =>
  readCatalog<PublicCategoryPage>(`/catalog/categories/${encodeURIComponent(slug)}`, { locale });

/** A live campaign's page header; null when unknown, not started, ended or stopped. */
export const fetchCampaign = (slug: string, locale: ContentLocale): Promise<PublicCampaign | null> =>
  readCatalog<PublicCampaign>(`/catalog/campaigns/${encodeURIComponent(slug)}`, { locale });
