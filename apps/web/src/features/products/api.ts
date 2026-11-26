import type { AdminProductsPage, BulkStatusResult, ProductStatus } from '@nuvora/contracts';
import { authorizedRequest } from '@/features/auth/session/session-store';
import type { ProductsQuery } from './query';

/** Back-office products (products.* permissions, enforced by the API). */
export const listProducts = (query: ProductsQuery): Promise<AdminProductsPage> => authorizedRequest('/products', { query });

export const bulkProductStatus = (ids: readonly string[], status: ProductStatus): Promise<BulkStatusResult> =>
  authorizedRequest('/products/bulk/status', { method: 'POST', body: { ids, status } });

export const bulkDeleteProducts = (ids: readonly string[]): Promise<{ deleted: number }> =>
  authorizedRequest('/products/bulk/delete', { method: 'POST', body: { ids } });
