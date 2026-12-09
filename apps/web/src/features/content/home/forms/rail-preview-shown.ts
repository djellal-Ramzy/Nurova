import { NEW_ARRIVALS_COUNT, type ProductRailSource } from '@nuvora/validation';

/** A count being typed (empty, out of range) previews as the nearest allowed one. */
export const clampCount = (count: number): number =>
  Number.isFinite(count) ? Math.min(NEW_ARRIVALS_COUNT.max, Math.max(NEW_ARRIVALS_COUNT.min, Math.round(count))) : NEW_ARRIVALS_COUNT.fallback;

/** How many products the row shows: picked products all show, every other source stops at the (clamped) count. */
export const railShownCount = (total: number | null | undefined, source: ProductRailSource, count: number): number => {
  if (!total) return 0;
  return source === 'picked' ? total : Math.min(total, clampCount(count));
};
