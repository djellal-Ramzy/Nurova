'use server';

import type { PublicFacets } from '@nuvora/contracts';
import { CONTENT_LOCALES, SLUG_MAX_LENGTH } from '@nuvora/validation';
import { z } from 'zod';
import { EMPTY_FACETS, fetchShopListing } from './catalog-api';
import { parseShopParams, toCatalogQuery, toFacetsQuery, type RawSearchParams } from './shop-params';

/** Bounds as loose as the catalogue API's own; the address rules below do the fine checking. */
const TEXT_MAX_LENGTH = 120;
const MAX_PAGE = 1_000;
const MAX_FILTERS = 20;

const stagedInputSchema = z.object({
  locale: z.enum(CONTENT_LOCALES),
  params: z.object({
    q: z.string().max(TEXT_MAX_LENGTH),
    sort: z.string().max(TEXT_MAX_LENGTH),
    priceMin: z.string().max(TEXT_MAX_LENGTH),
    priceMax: z.string().max(TEXT_MAX_LENGTH),
    inStock: z.boolean(),
    onSale: z.boolean(),
    page: z.number().int().min(1).max(MAX_PAGE),
    filters: z.array(z.string().max(TEXT_MAX_LENGTH)).max(MAX_FILTERS),
    options: z.array(z.string().max(TEXT_MAX_LENGTH)).max(MAX_FILTERS),
  }),
  category: z.string().min(1).max(SLUG_MAX_LENGTH).optional(),
  campaign: z.string().min(1).max(SLUG_MAX_LENGTH).optional(),
});

type StagedParams = z.infer<typeof stagedInputSchema>['params'];

/** The staged choice as the address would carry it, so it passes the same rules as a typed URL. */
const toRawSearchParams = (params: StagedParams): RawSearchParams => ({
  q: params.q,
  sort: params.sort,
  priceMin: params.priceMin,
  priceMax: params.priceMax,
  inStock: params.inStock ? '1' : '',
  onSale: params.onSale ? '1' : '',
  page: String(params.page),
  filter: params.filters,
  option: params.options,
});

/**
 * The filter counts for the phone sheet's staged choice: every option's
 * count and the total behind "Show N". A server action is a public endpoint,
 * so the input is checked here (empty facets when it is not valid) and then
 * re-read through the address rules. It reads the same cached listing as the
 * page, so "Show N" lands on a page from the same cache entry. The
 * catalogue is public: no session is needed.
 */
export const stagedFacetsAction = async (input: unknown): Promise<PublicFacets> => {
  const parsed = stagedInputSchema.safeParse(input);
  if (!parsed.success) return EMPTY_FACETS;
  const { locale, category, campaign } = parsed.data;
  const params = parseShopParams(toRawSearchParams(parsed.data.params));
  const { facets } = await fetchShopListing(toCatalogQuery(params, locale, category, campaign), toFacetsQuery(params, locale, category, campaign));
  return facets;
};
