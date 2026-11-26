import type { AttributeKind } from './catalog-admin.js';
import type { InventoryLevel } from './inventory.js';

/** Products as the back office sees them. Prices are decimal strings ("1500.00"). */

export const PRODUCT_STATUSES = ['draft', 'active', 'archived'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

export const PRODUCT_SORTS = ['updated', 'created', 'title', 'price', 'stock'] as const;
export type ProductSort = (typeof PRODUCT_SORTS)[number];

export const STOCK_FILTERS = ['in', 'low', 'out'] as const;
export type StockFilter = (typeof STOCK_FILTERS)[number];

/** Most related products a product can list. */
export const MAX_RELATED_PRODUCTS = 12;

export type ProductTranslationFields = {
  title: string;
  slug: string;
  /** Markdown. */
  description: string | null;
  shortDescription: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
};

export type ProductTranslations = { ar: ProductTranslationFields } & Partial<Record<'fr' | 'en', ProductTranslationFields>>;

export type AdminProductListItem = {
  id: string;
  status: ProductStatus;
  title: string;
  slug: string;
  thumbnailUrl: string | null;
  typeName: string | null;
  brand: string | null;
  variantCount: number;
  /** Sum of available stock over live tracked variants. */
  available: number;
  priceMin: string | null;
  priceMax: string | null;
  publishedAt: string | null;
  updatedAt: string;
};

export type AdminProductsPage = {
  items: AdminProductListItem[];
  total: number;
  page: number;
  pageSize: number;
};

export type AdminOptionValue = {
  id: string;
  value: string;
  valueAr: string | null;
  valueFr: string | null;
  valueEn: string | null;
  swatchHex: string | null;
  position: number;
};

export type AdminOption = {
  id: string;
  name: string;
  nameAr: string | null;
  nameFr: string | null;
  nameEn: string | null;
  position: number;
  values: AdminOptionValue[];
};

export type AdminVariant = {
  id: string;
  sku: string;
  barcode: string | null;
  title: string;
  price: string;
  compareAtPrice: string | null;
  costPrice: string | null;
  weightGrams: number | null;
  imageId: string | null;
  trackInventory: boolean;
  allowBackorder: boolean;
  isActive: boolean;
  position: number;
  optionValueIds: string[];
  inventory: InventoryLevel;
};

/** A product's value for one attribute; only the field matching the kind is set. */
export type AdminAttributeValue = {
  attributeId: string;
  code: string;
  kind: AttributeKind;
  textAr: string | null;
  textFr: string | null;
  textEn: string | null;
  /** Decimal string. */
  number: string | null;
  boolean: boolean | null;
  optionIds: string[];
};

export type MediaKindKey = 'image' | 'video';

/** Delivery URLs by size; for a video, `poster` is its first frame. */
export type MediaUrls = { thumbnail: string; medium: string; large: string; original: string; poster: string | null };

export type AdminMedia = {
  id: string;
  kind: MediaKindKey;
  publicId: string;
  urls: MediaUrls;
  altAr: string | null;
  altFr: string | null;
  altEn: string | null;
  format: string | null;
  width: number | null;
  height: number | null;
  bytes: number | null;
  durationSeconds: number | null;
  /** 0 is the featured media (thumbnail, first in the gallery). */
  position: number;
};

/** What the browser needs to upload straight to Cloudinary; send `params`, `signature` and `api_key` with the file. */
export type MediaSignature = {
  publicId: string;
  cloudName: string;
  apiKey: string;
  resourceType: MediaKindKey;
  uploadUrl: string;
  params: Record<string, string | number>;
  signature: string;
  maxBytes: number;
};

export type AdminProduct = {
  id: string;
  status: ProductStatus;
  typeName: string | null;
  brand: string | null;
  hasVariants: boolean;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  translations: ProductTranslations;
  categories: { id: string; name: string; isPrimary: boolean }[];
  tags: string[];
  related: { id: string; title: string; status: ProductStatus }[];
  options: AdminOption[];
  variants: AdminVariant[];
  attributeValues: AdminAttributeValue[];
  media: AdminMedia[];
};

/** Why a product cannot be published yet. */
export type PublishRequirement = 'description' | 'priced_variant' | `attribute:${string}`;

export type BulkStatusResult = {
  updated: string[];
  refused: { id: string; missing: PublishRequirement[] }[];
};
