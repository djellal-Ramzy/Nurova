import { Injectable, NotFoundException } from '@nestjs/common';
import { MAX_RELATED_PRODUCTS, type ContentLocaleKey, type PublicProductDetail, type PublicProductsPage, type PublicSale, type PublicSpecification } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { PrismaService } from '../../database/prisma.service.js';
import { DiscountLookupService } from '../discounts/discount-lookup.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { MediaStorage } from '../media/media-storage.js';
import { mediaUrlsOf } from '../media/media-urls.js';
import { toAttributeKind } from '../catalog-admin/attributes/attribute-view.js';
import { alternatesOf, pick, pickRow, preferLocale } from './localize.js';
import { ProductCardsService } from './product-cards.service.js';
import { PublicCategoriesService } from './public-categories.service.js';
import { DEFAULT_PUBLIC_PAGE_SIZE, type PublicProductsQuery } from './public-query.dto.js';
import { coveredBy, onSaleCondition, saleOf } from './sale-of.js';

const PRICE_DECIMALS = 2;
const FILTER_SEPARATOR = ':';

// One LIKE special character: backslash, percent or underscore. In "50%_off\" it finds "%", "_" and "\"; "abc" has none.
// https://regex101.com/?flavor=javascript&regex=%5B%5C%5C%25_%5D&flags=g&testString=50%25_off%5C%0Aabc
const LIKE_SPECIAL = /[\\%_]/g;

const escapeLike = (value: string): string => value.replace(LIKE_SPECIAL, (character) => `\\${character}`);

const DETAIL_INCLUDE = {
  translations: true,
  options: { orderBy: { position: 'asc' }, include: { values: { orderBy: { position: 'asc' } } } },
  variants: {
    where: { deletedAt: null, isActive: true },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    include: { optionValues: { select: { optionValueId: true } } },
  },
  media: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] },
  attributeValues: {
    where: { attribute: { isActive: true } },
    orderBy: { attribute: { position: 'asc' } },
    include: { attribute: true, options: { include: { option: true } } },
  },
  categories: { orderBy: { isPrimary: 'desc' }, select: { categoryId: true, category: { select: { path: true } } } },
  relatedFrom: { where: { kind: 'related' }, orderBy: { position: 'asc' }, select: { relatedProductId: true } },
} satisfies Prisma.ProductInclude;

/** Filters grouped by attribute: values of one attribute are alternatives, attributes combine. */
const groupFilters = (filters: readonly string[]): Map<string, string[]> =>
  filters.reduce((groups, filter) => {
    const [code, value] = filter.split(FILTER_SEPARATOR);
    return groups.set(code, [...(groups.get(code) ?? []), value]);
  }, new Map<string, string[]>());

const attributeCondition = (code: string, values: readonly string[]): Prisma.Sql => Prisma.sql`EXISTS (
  SELECT 1 FROM product_attribute_values pav
    JOIN attribute_definitions ad ON ad.id = pav.attribute_id AND ad.code = ${code} AND ad.filterable AND ad.is_active
    LEFT JOIN product_attribute_value_options pavo ON pavo.value_id = pav.id
    LEFT JOIN attribute_options ao ON ao.id = pavo.option_id
   WHERE pav.product_id = p.id
     AND (ao.code = ANY(${[...values]}::text[])
          OR (ad.kind = 'boolean' AND pav.boolean_value::text = ANY(${[...values]}::text[]))))`;

/**
 * The storefront's products: only visible ones, only public fields. Variant
 * availability is a flag; exact stock and cost never leave the server.
 */
@Injectable()
export class PublicProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly storage: MediaStorage,
    private readonly cards: ProductCardsService,
    private readonly categories: PublicCategoriesService,
    private readonly discounts: DiscountLookupService,
  ) {}

  async list(query: PublicProductsQuery): Promise<PublicProductsPage> {
    const locale = query.locale ?? 'ar';
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? DEFAULT_PUBLIC_PAGE_SIZE;
    const where: Prisma.Sql[] = [];
    if (query.category) {
      const category = await this.categories.findActive(query.category, locale);
      if (!category) return { items: [], total: 0, page, pageSize };
      where.push(Prisma.sql`EXISTS (
        SELECT 1 FROM product_categories pc JOIN categories c ON c.id = pc.category_id
         WHERE pc.product_id = p.id AND (c.id = ${category.id}::uuid OR starts_with(c.path, ${`${category.path}/`})))`);
    }
    if (query.q) {
      where.push(Prisma.sql`EXISTS (
        SELECT 1 FROM product_translations st
         WHERE st.product_id = p.id
           AND (st.search_vector @@ plainto_tsquery('nuvora_search', normalize_search_text(${query.q}))
                OR normalize_search_text(st.title) LIKE '%' || normalize_search_text(${escapeLike(query.q)}) || '%'))`);
    }
    if (query.campaign !== undefined || query.onSale) {
      const campaigns = await this.discounts.liveCampaigns(new Date());
      if (query.onSale) where.push(onSaleCondition(campaigns));
      if (query.campaign !== undefined) {
        const chosen = campaigns.find((rule) => rule.slug === query.campaign);
        if (!chosen) return { items: [], total: 0, page, pageSize };
        where.push(coveredBy(chosen));
      }
    }
    if (query.ids) where.push(Prisma.sql`p.id = ANY(${query.ids}::uuid[])`);
    groupFilters(query.filter ?? []).forEach((values, code) => where.push(attributeCondition(code, values)));
    const having: Prisma.Sql[] = [];
    if (query.inStock) having.push(Prisma.sql`s.available`);
    if (query.priceMin !== undefined) having.push(Prisma.sql`s.price_max >= ${query.priceMin}`);
    if (query.priceMax !== undefined) having.push(Prisma.sql`s.price_min <= ${query.priceMax}`);
    const { items, total } = await this.cards.query(locale, { where, having, sort: query.sort ?? 'newest', idOrder: query.ids && !query.sort ? query.ids : undefined, limit: pageSize, offset: (page - 1) * pageSize });
    return { items, total, page, pageSize };
  }

  async detail(slug: string, locale: ContentLocaleKey): Promise<PublicProductDetail> {
    // Visible, and with something to sell: a product whose variants are all inactive is hidden like in the list.
    const matches = await this.prisma.productTranslation.findMany({
      where: {
        slug,
        product: { status: 'active', deletedAt: null, publishedAt: { lte: new Date() }, variants: { some: { deletedAt: null, isActive: true } } },
      },
      select: { productId: true, locale: true },
    });
    const match = preferLocale(locale, matches);
    if (!match) throw new NotFoundException('Product not found');
    const product = await this.prisma.product.findUniqueOrThrow({ where: { id: match.productId }, include: DETAIL_INCLUDE });
    const chosen = pickRow(locale, product.translations);
    if (!chosen) throw new NotFoundException('Product not found');
    const levels = await this.inventory.levels(product.variants.map((variant) => variant.id));

    const variants = product.variants.map((variant) => {
      const level = levels.get(variant.id);
      const available = level?.available ?? 0;
      const threshold = level?.lowStockThreshold ?? null;
      return {
        id: variant.id,
        sku: variant.sku,
        title: variant.title,
        price: variant.price.toFixed(PRICE_DECIMALS),
        compareAtPrice: variant.compareAtPrice?.toFixed(PRICE_DECIMALS) ?? null,
        optionValueIds: variant.optionValues.map((link) => link.optionValueId),
        available: !variant.trackInventory || variant.allowBackorder || available > 0,
        lowStock: variant.trackInventory && available > 0 && threshold !== null && available <= threshold,
        imageId: variant.imageId,
      };
    });

    return {
      slug,
      canonicalSlug: chosen.row.slug,
      contentLocale: chosen.contentLocale,
      indexable: chosen.contentLocale === locale,
      alternates: alternatesOf(product.translations),
      title: chosen.row.title,
      description: chosen.row.description,
      shortDescription: chosen.row.shortDescription,
      seoTitle: chosen.row.seoTitle,
      seoDescription: chosen.row.seoDescription,
      brand: product.brand,
      typeName: product.typeName,
      available: variants.some((variant) => variant.available),
      options: product.options.map((option) => ({
        name: pick(locale, { ar: option.nameAr, fr: option.nameFr, en: option.nameEn }) ?? option.name,
        values: option.values.map((value) => ({
          id: value.id,
          label: pick(locale, { ar: value.valueAr, fr: value.valueFr, en: value.valueEn }) ?? value.value,
          swatchHex: value.swatchHex,
        })),
      })),
      variants,
      media: product.media.map((media) => ({
        id: media.id,
        kind: media.kind === 'video' ? 'video' : 'image',
        urls: mediaUrlsOf(this.storage, media),
        alt: pick(locale, { ar: media.altAr, fr: media.altFr, en: media.altEn }),
        width: media.width,
        height: media.height,
      })),
      specifications: product.attributeValues.map((value): PublicSpecification => {
        const { attribute } = value;
        return {
          code: attribute.code,
          label: pick(locale, { ar: attribute.labelAr, fr: attribute.labelFr, en: attribute.labelEn }) ?? attribute.code,
          kind: toAttributeKind(attribute.kind),
          unit: attribute.unit,
          text: pick(locale, { ar: value.textAr, fr: value.textFr, en: value.textEn }),
          number: value.numberValue?.toString() ?? null,
          boolean: value.booleanValue,
          options: value.options
            .toSorted((a, b) => a.option.position - b.option.position)
            .map((link) => pick(locale, { ar: link.option.labelAr, fr: link.option.labelFr, en: link.option.labelEn }) ?? link.option.code),
        };
      }),
      breadcrumbs: product.categories[0] ? await this.categories.breadcrumbs(product.categories[0].categoryId, locale) : [],
      related: await this.related(product.id, product.relatedFrom, product.categories[0]?.categoryId ?? null, locale),
      sale: await this.saleOfDetail(product),
    };
  }

  /** The sale of the cheapest active variant (the first of them on a tie). */
  private async saleOfDetail(product: Prisma.ProductGetPayload<{ include: typeof DETAIL_INCLUDE }>): Promise<PublicSale | null> {
    const cheapest = product.variants.reduce<(typeof product.variants)[number] | null>((best, variant) => (best === null || variant.price.lt(best.price) ? variant : best), null);
    if (!cheapest) return null;
    return saleOf(await this.discounts.liveCampaigns(new Date()), {
      productId: product.id,
      categoryPaths: product.categories.map((link) => link.category.path),
      price: cheapest.price,
      compareAt: cheapest.compareAtPrice,
    });
  }

  /** The merchant's choice when any of it is visible, else other products of the primary category. */
  private async related(
    productId: string,
    chosen: readonly { relatedProductId: string }[],
    primaryCategoryId: string | null,
    locale: ContentLocaleKey,
  ) {
    const picked = await this.cards.byIds(
      locale,
      chosen.map((link) => link.relatedProductId),
    );
    if (picked.length > 0 || !primaryCategoryId) return picked;
    const { items } = await this.cards.query(locale, {
      where: [
        Prisma.sql`p.id <> ${productId}::uuid`,
        Prisma.sql`EXISTS (SELECT 1 FROM product_categories pc WHERE pc.product_id = p.id AND pc.category_id = ${primaryCategoryId}::uuid)`,
      ],
      having: [],
      sort: 'newest',
      limit: MAX_RELATED_PRODUCTS,
      offset: 0,
    });
    return items;
  }
}
