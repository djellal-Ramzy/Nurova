import type { ShopParams } from './shop-params';

/** The phone sheet waits this long after the last choice before asking for the new total. */
export const STAGED_COUNT_DELAY_MS = 300;

/** A choice made inside the phone sheet: not sent yet, back on page 1 like any filter change. */
export const toggleStaged = (params: ShopParams, patch: Partial<ShopParams>): ShopParams => ({ ...params, ...patch, page: 1 });

/** How many choices are active: the search, the price range as one, in stock, on sale, each attribute and option value. */
export const chosenCount = (params: ShopParams): number =>
  [params.q !== '', params.priceMin !== '' || params.priceMax !== '', params.inStock, params.onSale].filter(Boolean).length +
  params.filters.length +
  params.options.length;
