'use server';

import { fetchProducts } from '@/features/shop/catalog-api';
import { railQuery, type ProductRailSectionData } from '../../storefront/merchandising';

/** What a rail would ask the shop for: the draft, with the category as its shop slug. */
export type RailPreviewInput = Pick<ProductRailSectionData, 'source' | 'categorySlug' | 'productIds' | 'count'>;

const PREVIEW_PAGE_SIZE = 1;
/** The preview reads the Arabic catalogue, the store's reference language. */
const PREVIEW_LOCALE = 'ar';
const PREVIEW_SECTION_ID = 'preview';

/**
 * How many products the shop has for this rail right now (the catalogue's own
 * total, so only one product travels). Null when the rail has nothing to ask for.
 * Runs on the server: the public catalogue is read from there, like the storefront does.
 */
export const countRailProducts = async (input: RailPreviewInput): Promise<number | null> => {
  const query = railQuery({ ...input, id: PREVIEW_SECTION_ID, kind: 'product_rail', title: '', seeAll: false }, PREVIEW_LOCALE);
  if (query === null) return null;
  const page = await fetchProducts({ ...query, pageSize: PREVIEW_PAGE_SIZE });
  return page.total;
};
