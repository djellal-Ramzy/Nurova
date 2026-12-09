import type { PublicSale } from './discounts.js';
import type { AttributeKind, ContentLocaleKey } from './catalog-admin.js';
import type { MediaKindKey, MediaUrls } from './products-admin.js';

/**
 * The storefront catalogue: published products only, public fields only.
 * Never cost prices, exact stock counts or drafts. Texts come in the
 * requested language, falling back to Arabic; `contentLocale` says which.
 */

export const PUBLIC_PRODUCT_SORTS = ['newest', 'price_asc', 'price_desc', 'best_selling'] as const;
export type PublicProductSort = (typeof PUBLIC_PRODUCT_SORTS)[number];

export type PublicMedia = {
  id: string;
  kind: MediaKindKey;
  urls: MediaUrls;
  alt: string | null;
  width: number | null;
  height: number | null;
};

export type PublicProductCard = {
  slug: string;
  title: string;
  /** The language of `title`: the requested one, or Arabic when it has no translation. */
  contentLocale: ContentLocaleKey;
  priceMin: string;
  priceMax: string;
  /** The highest compare-at price over variants, when any is set above its price. */
  compareAtPrice: string | null;
  available: boolean;
  image: PublicMedia | null;
  /** A live campaign or compare-at price on the cheapest variant. */
  sale: PublicSale | null;
};

export type PublicProductsPage = {
  items: PublicProductCard[];
  total: number;
  page: number;
  pageSize: number;
};

export type PublicOption = {
  name: string;
  values: { id: string; label: string; swatchHex: string | null }[];
};

export type PublicVariant = {
  /** The id the cart takes. */
  id: string;
  sku: string;
  title: string;
  price: string;
  compareAtPrice: string | null;
  optionValueIds: string[];
  /** Can be bought now (in stock, or not tracked, or backorder allowed). */
  available: boolean;
  /** Few left (at or under the merchant's alert threshold). */
  lowStock: boolean;
  imageId: string | null;
};

export type PublicSpecification = {
  code: string;
  label: string;
  kind: AttributeKind;
  unit: string | null;
  text: string | null;
  number: string | null;
  boolean: boolean | null;
  /** Labels of the chosen options (select, multiselect). */
  options: string[];
};

export type PublicCategoryLink = { slug: string; name: string };

export type PublicProductDetail = {
  slug: string;
  /** The slug of this product in the requested language (Arabic when untranslated); redirect when it differs from the one asked for. */
  canonicalSlug: string;
  contentLocale: ContentLocaleKey;
  /** False when the requested language has no translation: the page shows Arabic and must not be indexed. */
  indexable: boolean;
  /** Slugs of the languages that exist, for hreflang. */
  alternates: Partial<Record<ContentLocaleKey, string>>;
  title: string;
  /** Markdown. */
  description: string | null;
  shortDescription: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  brand: string | null;
  typeName: string | null;
  available: boolean;
  options: PublicOption[];
  variants: PublicVariant[];
  media: PublicMedia[];
  specifications: PublicSpecification[];
  /** Primary category first, each with its ancestors before it (breadcrumbs). */
  breadcrumbs: PublicCategoryLink[];
  related: PublicProductCard[];
  sale: PublicSale | null;
};

export type PublicCategoryNode = {
  slug: string;
  name: string;
  contentLocale: ContentLocaleKey;
  imageUrl: string | null;
  children: PublicCategoryNode[];
};

export type PublicFilter = {
  code: string;
  label: string;
  kind: AttributeKind;
  unit: string | null;
  options: { code: string; label: string }[];
};

export type PublicCategoryPage = {
  slug: string;
  canonicalSlug: string;
  contentLocale: ContentLocaleKey;
  indexable: boolean;
  alternates: Partial<Record<ContentLocaleKey, string>>;
  name: string;
  description: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  breadcrumbs: PublicCategoryLink[];
  children: PublicCategoryLink[];
  /** The category's filterable attributes (its ancestors' included). */
  filters: PublicFilter[];
};

/** One choice of a filter group and how many products choosing it would leave. */
export type PublicFacetCount = { code: string; label: string; count: number };

/**
 * Filter counts for the shop: each group is counted with every other
 * group's filters applied (not its own), so a chosen value keeps its
 * siblings countable.
 */
export type PublicFacets = {
  /** Products matching every filter (the product list's total). */
  total: number;
  /** The price customers pay, over every filter except the price range; null when nothing matches. */
  price: { min: string; max: string } | null;
  /** Children of the current category (roots without one); zero counts kept. */
  categories: { slug: string; name: string; count: number }[];
  /** Option codes, or "true" (label "") for a yes/no attribute. */
  attributes: { code: string; label: string; kind: AttributeKind; unit: string | null; options: PublicFacetCount[] }[];
  /** `name` and `values[].code` are the trimmed lowercase keys the `option` filter takes. */
  variantOptions: { name: string; label: string; values: (PublicFacetCount & { swatchHex: string | null })[] }[];
  inStock: number;
  onSale: number;
};
