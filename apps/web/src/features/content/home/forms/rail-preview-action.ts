'use server';

import { NEW_ARRIVALS_COUNT, PRODUCT_RAIL_SOURCES, RAIL_PRODUCT_IDS } from '@nuvora/validation';
import { z } from 'zod';
import { fetchProducts } from '@/features/shop/catalog-api';
import { railQuery, type ProductRailSectionData } from '../../storefront/merchandising';

/** What a rail would ask the shop for: the draft, with the category as its shop slug. */
export type RailPreviewInput = Pick<ProductRailSectionData, 'source' | 'categorySlug' | 'productIds' | 'count'>;

const PREVIEW_PAGE_SIZE = 1;
const SLUG_MAX_LENGTH = 200;
/** The preview reads the Arabic catalogue, the store's reference language. */
const PREVIEW_LOCALE = 'ar';
const PREVIEW_SECTION_ID = 'preview';

/** A server action is a public endpoint: its input is checked here, whatever the types say. */
const previewInputSchema = z.object({
  source: z.enum(PRODUCT_RAIL_SOURCES),
  categorySlug: z.string().min(1).max(SLUG_MAX_LENGTH).nullable(),
  productIds: z
    .array(z.uuid())
    .max(RAIL_PRODUCT_IDS.max)
    .refine((ids) => new Set(ids).size === ids.length),
  count: z.number().int().min(NEW_ARRIVALS_COUNT.min).max(NEW_ARRIVALS_COUNT.max),
});

/**
 * How many products the shop has for this rail right now (the catalogue's own
 * total, so only one product travels). Null when the input is not a valid rail
 * or the rail has nothing to ask for. The data is the public catalogue's, so
 * no session is needed (the admin signs in with a client-held token anyway).
 * Runs on the server: the public catalogue is read from there, like the storefront does.
 */
export const countRailProducts = async (input: unknown): Promise<number | null> => {
  const parsed = previewInputSchema.safeParse(input);
  if (!parsed.success) return null;
  const query = railQuery({ ...parsed.data, id: PREVIEW_SECTION_ID, kind: 'product_rail', title: '', seeAll: false }, PREVIEW_LOCALE);
  if (query === null) return null;
  const page = await fetchProducts({ ...query, pageSize: PREVIEW_PAGE_SIZE });
  return page.total;
};
