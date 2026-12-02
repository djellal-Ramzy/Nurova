import type { ProductSort, ProductStatus, StockFilter } from '@nuvora/contracts';

export const PRODUCTS_PAGE_SIZE = 25;

/** What the list screen holds: text inputs stay strings until they are sent. */
export type ProductFilters = {
  q: string;
  status: ProductStatus | '';
  stock: StockFilter | '';
  categoryId: string;
  priceMin: string;
  priceMax: string;
  sort: ProductSort;
  order: 'asc' | 'desc';
  page: number;
};

export const DEFAULT_PRODUCT_FILTERS: ProductFilters = {
  q: '',
  status: '',
  stock: '',
  categoryId: '',
  priceMin: '',
  priceMax: '',
  sort: 'updated',
  order: 'desc',
  page: 1,
};

export type ProductsQuery = Partial<{
  q: string;
  status: ProductStatus;
  stock: StockFilter;
  categoryId: string;
  priceMin: number;
  priceMax: number;
}> & { sort: ProductSort; order: 'asc' | 'desc'; page: number; pageSize: number };

const toPrice = (value: string): number | undefined => {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
};

/** GET /api/products parameters: unset filters are left out. */
export const toProductsQuery = (filters: ProductFilters): ProductsQuery => {
  const q = filters.q.trim();
  const priceMin = toPrice(filters.priceMin);
  const priceMax = toPrice(filters.priceMax);
  return {
    ...(q ? { q } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.stock ? { stock: filters.stock } : {}),
    ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
    ...(priceMin === undefined ? {} : { priceMin }),
    ...(priceMax === undefined ? {} : { priceMax }),
    sort: filters.sort,
    order: filters.order,
    page: filters.page,
    pageSize: PRODUCTS_PAGE_SIZE,
  };
};
