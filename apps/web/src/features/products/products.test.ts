import type { PermissionKey } from '@nuvora/contracts';
import { describe, expect, test } from 'vitest';
import { LIVE_NAV } from '@/features/admin/navigation';
import { hasPermission } from '@/features/auth/use-session';
import { PLANNED_MODULE_KEYS } from '@/config/capabilities';
import { productActions } from './access';
import { DEFAULT_PRODUCT_FILTERS, toProductsQuery } from './query';

const PAGE_SIZE = 25;
const THIRD_PAGE = 3;
const MIN_PRICE = 1500;

const visibleKeys = (permissions: readonly PermissionKey[]): string[] =>
  LIVE_NAV.filter((item) => hasPermission({ permissions: [...permissions] }, ...item.permissions)).map((item) => item.key);

describe('products list', () => {
  test('sends only the filters that are set', () => {
    expect(toProductsQuery(DEFAULT_PRODUCT_FILTERS)).toEqual({ sort: 'updated', order: 'desc', page: 1, pageSize: PAGE_SIZE });
    expect(toProductsQuery({ ...DEFAULT_PRODUCT_FILTERS, q: '  robe  ', status: 'active', stock: 'low', page: THIRD_PAGE })).toEqual({
      q: 'robe',
      status: 'active',
      stock: 'low',
      sort: 'updated',
      order: 'desc',
      page: THIRD_PAGE,
      pageSize: PAGE_SIZE,
    });
  });

  test('sends a price range only when it is a number', () => {
    expect(toProductsQuery({ ...DEFAULT_PRODUCT_FILTERS, priceMin: '1500', priceMax: 'abc' })).toMatchObject({ priceMin: MIN_PRICE });
    expect(toProductsQuery({ ...DEFAULT_PRODUCT_FILTERS, priceMin: '1500', priceMax: 'abc' })).not.toHaveProperty('priceMax');
  });

  test('the menu item shows with products.read and the module is no longer "awaiting backend"', () => {
    expect(visibleKeys(['products.read'])).toContain('products');
    expect(visibleKeys(['customers.read'])).not.toContain('products');
    expect(PLANNED_MODULE_KEYS).not.toContain('products');
    // Orders (with returns) are live screens, not a planned module.
    expect(PLANNED_MODULE_KEYS).not.toContain('orders');
  });

  test('bulk actions follow the permissions', () => {
    expect(productActions({ permissions: ['products.read'] })).toEqual({ edit: false, publish: false, remove: false });
    expect(productActions({ permissions: ['products.read', 'products.write'] })).toEqual({ edit: true, publish: false, remove: false });
    expect(productActions({ permissions: ['products.read', 'products.publish', 'products.delete'] })).toEqual({ edit: false, publish: true, remove: true });
  });
});
