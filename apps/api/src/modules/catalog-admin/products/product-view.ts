import { PRODUCT_STATUSES, type AdminProduct, type InventoryLevel, type MediaUrls, type ProductStatus, type ProductTranslationFields } from '@nuvora/contracts';
import type { Prisma } from '@nuvora/database';
import { toAttributeKind } from '../attributes/attribute-view.js';

const ARABIC = { locale: 'ar' } as const;
const PRICE_DECIMALS = 2;

export const PRODUCT_INCLUDE = {
  translations: true,
  categories: {
    orderBy: { isPrimary: 'desc' },
    include: { category: { select: { id: true, translations: { where: ARABIC, select: { name: true } } } } },
  },
  tags: { include: { tag: true } },
  relatedFrom: {
    where: { kind: 'related', related: { deletedAt: null } },
    orderBy: { position: 'asc' },
    include: { related: { select: { id: true, status: true, translations: { where: ARABIC, select: { title: true } } } } },
  },
  options: { orderBy: { position: 'asc' }, include: { values: { orderBy: { position: 'asc' } } } },
  media: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] },
  attributeValues: {
    orderBy: { attribute: { position: 'asc' } },
    include: { attribute: { select: { code: true, kind: true } }, options: { select: { optionId: true } } },
  },
  variants: {
    where: { deletedAt: null },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    include: { optionValues: { select: { optionValueId: true } } },
  },
} satisfies Prisma.ProductInclude;

export type ProductRow = Prisma.ProductGetPayload<{ include: typeof PRODUCT_INCLUDE }>;

export const isProductStatus = (value: string): value is ProductStatus => PRODUCT_STATUSES.some((status) => status === value);

export const toStatus = (value: string): ProductStatus => {
  // The column only ever receives these values from this module.
  if (!isProductStatus(value)) throw new Error(`Unknown product status "${value}"`);
  return value;
};

export const money = (value: Prisma.Decimal): string => value.toFixed(PRICE_DECIMALS);

const optionalMoney = (value: Prisma.Decimal | null): string | null => (value === null ? null : money(value));

const toTranslation = (row: ProductRow['translations'][number]): ProductTranslationFields => ({
  title: row.title,
  slug: row.slug,
  description: row.description,
  shortDescription: row.shortDescription,
  seoTitle: row.seoTitle,
  seoDescription: row.seoDescription,
});

const translationsOf = (row: ProductRow): AdminProduct['translations'] => {
  const byLocale = new Map(row.translations.map((translation) => [translation.locale, toTranslation(translation)]));
  const arabic = byLocale.get('ar');
  // Creation requires Arabic and it cannot be removed.
  if (!arabic) throw new Error(`Product ${row.id} has no Arabic translation`);
  const optional = Object.fromEntries(
    (['fr', 'en'] as const).flatMap((locale) => {
      const fields = byLocale.get(locale);
      return fields ? [[locale, fields]] : [];
    }),
  );
  return { ar: arabic, ...optional };
};

/** Builds the delivery URLs of one media row (see mediaUrlsOf). */
export type MediaUrlBuilder = (media: ProductRow['media'][number]) => MediaUrls;

export const toAdminProduct = (row: ProductRow, levels: Map<string, InventoryLevel>, urlsOf: MediaUrlBuilder): AdminProduct => ({
  id: row.id,
  status: toStatus(row.status),
  typeName: row.typeName,
  brand: row.brand,
  hasVariants: row.hasVariants,
  publishedAt: row.publishedAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
  translations: translationsOf(row),
  categories: row.categories.map((link) => ({
    id: link.category.id,
    name: link.category.translations[0]?.name ?? '',
    isPrimary: link.isPrimary,
  })),
  tags: row.tags.map((link) => link.tag.name).toSorted((a, b) => a.localeCompare(b)),
  related: row.relatedFrom.map((link) => ({
    id: link.related.id,
    title: link.related.translations[0]?.title ?? '',
    status: toStatus(link.related.status),
  })),
  options: row.options.map((option) => ({
    id: option.id,
    name: option.name,
    nameAr: option.nameAr,
    nameFr: option.nameFr,
    nameEn: option.nameEn,
    position: option.position,
    values: option.values.map((value) => ({
      id: value.id,
      value: value.value,
      valueAr: value.valueAr,
      valueFr: value.valueFr,
      valueEn: value.valueEn,
      swatchHex: value.swatchHex,
      position: value.position,
    })),
  })),
  media: row.media.map((media) => ({
    id: media.id,
    kind: media.kind === 'video' ? 'video' : 'image',
    publicId: media.storageKey,
    urls: urlsOf(media),
    altAr: media.altAr,
    altFr: media.altFr,
    altEn: media.altEn,
    format: media.format,
    width: media.width,
    height: media.height,
    bytes: media.bytes,
    durationSeconds: media.durationSeconds === null ? null : Number(media.durationSeconds),
    position: media.position,
  })),
  attributeValues: row.attributeValues.map((value) => ({
    attributeId: value.attributeId,
    code: value.attribute.code,
    kind: toAttributeKind(value.attribute.kind),
    textAr: value.textAr,
    textFr: value.textFr,
    textEn: value.textEn,
    number: value.numberValue?.toString() ?? null,
    boolean: value.booleanValue,
    optionIds: value.options.map((option) => option.optionId),
  })),
  variants: row.variants.map((variant) => {
    const inventory = levels.get(variant.id);
    if (!inventory) throw new Error(`No stock level for variant ${variant.id}`);
    return {
      id: variant.id,
      sku: variant.sku,
      barcode: variant.barcode,
      title: variant.title,
      price: money(variant.price),
      compareAtPrice: optionalMoney(variant.compareAtPrice),
      costPrice: optionalMoney(variant.costPrice),
      weightGrams: variant.weightGrams,
      imageId: variant.imageId,
      trackInventory: variant.trackInventory,
      allowBackorder: variant.allowBackorder,
      isActive: variant.isActive,
      position: variant.position,
      optionValueIds: variant.optionValues.map((link) => link.optionValueId),
      inventory,
    };
  }),
});
