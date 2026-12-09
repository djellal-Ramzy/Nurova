import type { PublicSection } from '@nuvora/contracts';
import type { QueryValue } from '@/features/shop/catalog-api';
import { localizePath, type Locale } from '@/i18n/config';

export type ProductRailSectionData = Extract<PublicSection, { kind: 'product_rail' }>;
export type RowLayout = 'hidden' | 'grid' | 'row';

/** Up to this many products fill a grid of equal cards; from one more up, the scrolling row. */
const GRID_MAX = 3;

type RailQueryBuilder = (section: ProductRailSectionData) => Record<string, QueryValue>;

const SOURCE_QUERY: Readonly<Record<ProductRailSectionData['source'], RailQueryBuilder>> = {
  best_sellers: () => ({ sort: 'best_selling' }),
  on_sale: () => ({ onSale: true }),
  category: (section) => ({ category: section.categorySlug ?? undefined }),
  picked: (section) => ({ ids: section.productIds }),
};

/** A category rail without its category, or a picked rail without products, would show the whole catalogue: those have no query. */
const isUnfilterable = (section: ProductRailSectionData): boolean =>
  (section.source === 'category' && !section.categorySlug) || (section.source === 'picked' && section.productIds.length === 0);

/** A rail only ever offers what can be bought; a picked rail asks for exactly its products. Null when there is nothing to ask for. */
export const railQuery = (section: ProductRailSectionData, locale: Locale): Record<string, QueryValue> | null =>
  isUnfilterable(section)
    ? null
    : {
        locale,
        inStock: true,
        pageSize: section.source === 'picked' ? section.productIds.length : section.count,
        ...SOURCE_QUERY[section.source](section),
      };

type SeeAllBuilder = (section: ProductRailSectionData) => string | null;

/** The shop opens on best sellers; a rail without a sort lists newest first, so its page asks for that order too. */
const NEWEST = 'sort=newest';

/** The new arrivals row lists newest first; its "see all" opens the shop in the same order. */
export const NEW_ARRIVALS_PATH = `/shop?${NEWEST}`;

const SEE_ALL_PATH: Readonly<Record<ProductRailSectionData['source'], SeeAllBuilder>> = {
  best_sellers: () => '/shop',
  on_sale: () => `/shop?onSale=1&${NEWEST}`,
  category: (section) => (section.categorySlug ? `/shop/c/${encodeURIComponent(section.categorySlug)}?${NEWEST}` : null),
  picked: () => null,
};

export const seeAllHref = (section: ProductRailSectionData, locale: Locale): string | null => {
  const path = section.seeAll ? SEE_ALL_PATH[section.source](section) : null;
  return path === null ? null : localizePath(locale, path);
};

export const rowLayout = (count: number): RowLayout => {
  if (count <= 0) return 'hidden';
  return count <= GRID_MAX ? 'grid' : 'row';
};
