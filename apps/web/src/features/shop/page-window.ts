/** How many page numbers the pager shows at once. */
export const PAGE_WINDOW = 5;

const HALF_WINDOW = Math.floor(PAGE_WINDOW / 2);

/** Up to PAGE_WINDOW consecutive pages that contain `page`, kept inside 1..pages. */
export const pageWindow = (page: number, pages: number): number[] => {
  const size = Math.min(PAGE_WINDOW, pages);
  const start = Math.max(1, Math.min(page - HALF_WINDOW, pages - size + 1));
  return Array.from({ length: size }, (_, index) => start + index);
};
