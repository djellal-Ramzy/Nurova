/** How many page numbers the pager shows at once. */
export const PAGE_WINDOW = 5;

const HALF_WINDOW = Math.floor(PAGE_WINDOW / 2);

/** Up to PAGE_WINDOW consecutive pages that contain `page`, kept inside 1..pages. */
export const pageWindow = (page: number, pages: number): number[] => {
  const size = Math.min(PAGE_WINDOW, pages);
  const start = Math.max(1, Math.min(page - HALF_WINDOW, pages - size + 1));
  return Array.from({ length: size }, (_, index) => start + index);
};

/** What an empty grid means: nothing (there are cards), a page past the last one, filters that match nothing, or an empty catalogue. */
export type EmptyKind = 'none' | 'past_end' | 'no_match' | 'no_products';

/** Why the grid is empty, from the cards on this page, the listing's total and whether filters are chosen. */
export const emptyKind = (itemCount: number, total: number, filtered: boolean): EmptyKind => {
  if (itemCount > 0) return 'none';
  if (total > 0) return 'past_end';
  return filtered ? 'no_match' : 'no_products';
};

/** The previous arrow's page, never past the last page (a stale page=9 of 2 goes back to 2). */
export const previousPage = (page: number, pages: number): number => Math.min(page - 1, pages);

/**
 * The listing's total. The list counts only the rows it returns, so a page past the last one says 0;
 * the facets (same address, same cache entry) count the whole result.
 */
export const listingTotal = (itemCount: number, pageTotal: number, facetsTotal: number): number => (itemCount > 0 ? pageTotal : facetsTotal);
