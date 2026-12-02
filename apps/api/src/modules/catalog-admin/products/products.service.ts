import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { AdminProduct, BulkStatusResult, ProductStatus, PublishRequirement } from '@nuvora/contracts';
import type { ContentLocale } from '@nuvora/validation';
import type { Prisma } from '@nuvora/database';
import { PrismaService } from '../../../database/prisma.service.js';
import { InventoryService } from '../../inventory/inventory.service.js';
import { MediaStorage } from '../../media/media-storage.js';
import { mediaUrlsOf } from '../../media/media-urls.js';
import { conflictOnDuplicate } from '../catalog-errors.js';
import { CategoriesService } from '../categories/categories.service.js';
import type { CreateProductDto, ProductCategoryDto, ProductTranslationDto, UpdateProductDto } from './products.dto.js';
import { offeredAttributeIds } from './offered-attributes.js';
import { PRODUCT_INCLUDE, toAdminProduct } from './product-view.js';

type Tx = Prisma.TransactionClient;

const TRANSACTION_TIMEOUT_MS = 10_000;
const TRANSACTION_OPTIONS = { timeout: TRANSACTION_TIMEOUT_MS } as const;
const DEFAULT_VARIANT_TITLE = 'Default';
const SKU_PREFIX = 'NV-';
/** The random tail of a UUIDv7 (its head is a timestamp shared by products created together). */
const SKU_ID_CHARS = 12;
const RELATED_KIND = 'related';
/** Appended to a deleted product's slugs: the double hyphen can never be part of a valid slug. */
const DELETED_SLUG_MARK = '--deleted-';

const slugTaken = <T>(work: () => Promise<T>): Promise<T> =>
  conflictOnDuplicate(work, 'slug_taken', 'This slug is already used in this language');

const translationData = (fields: ProductTranslationDto) => ({
  title: fields.title,
  slug: fields.slug,
  description: fields.description ?? null,
  shortDescription: fields.shortDescription ?? null,
  seoTitle: fields.seoTitle ?? null,
  seoDescription: fields.seoDescription ?? null,
});

const defaultSku = (productId: string): string => `${SKU_PREFIX}${productId.replaceAll('-', '').slice(-SKU_ID_CHARS).toUpperCase()}`;

const hasContent = (value: {
  textAr: string | null;
  numberValue: Prisma.Decimal | null;
  booleanValue: boolean | null;
  _count: { options: number };
}): boolean => Boolean(value.textAr?.trim()) || value.numberValue !== null || value.booleanValue !== null || value._count.options > 0;

/**
 * Back-office products. A product always has at least one variant: the
 * hidden default one, unpriced and inactive until the merchant prices it,
 * becomes the first combination once options exist (Task 5).
 */
@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly categories: CategoriesService,
    private readonly storage: MediaStorage,
  ) {}

  async get(id: string): Promise<AdminProduct> {
    const row = await this.prisma.product.findFirst({ where: { id, deletedAt: null }, include: PRODUCT_INCLUDE });
    if (!row) throw new NotFoundException('Product not found');
    const levels = await this.inventory.levels(row.variants.map((variant) => variant.id));
    return toAdminProduct(row, levels, (media) => mediaUrlsOf(this.storage, media));
  }

  async create(input: CreateProductDto): Promise<AdminProduct> {
    const translations = (['ar', 'fr', 'en'] as const).flatMap((locale) => {
      const fields = input.translations[locale];
      return fields ? [{ locale, ...translationData(fields) }] : [];
    });
    const id = await this.transaction(async (tx) => {
      const product = await slugTaken(() =>
        tx.product.create({
          data: { typeName: input.typeName ?? null, brand: input.brand ?? null, translations: { create: translations } },
        }),
      );
      await tx.productVariant.create({
        data: { productId: product.id, sku: defaultSku(product.id), title: DEFAULT_VARIANT_TITLE, price: 0, isActive: false },
      });
      return product.id;
    });
    return this.get(id);
  }

  async update(id: string, input: UpdateProductDto): Promise<AdminProduct> {
    await this.transaction(async (tx) => {
      await this.require(tx, id);
      await tx.product.update({ where: { id }, data: { typeName: input.typeName, brand: input.brand, updatedAt: new Date() } });
      if (input.tags) await this.writeTags(tx, id, input.tags);
      if (input.categories) await this.writeCategories(tx, id, input.categories);
      if (input.related) await this.writeRelated(tx, id, input.related);
    });
    return this.get(id);
  }

  async putTranslation(id: string, locale: ContentLocale, fields: ProductTranslationDto): Promise<AdminProduct> {
    await this.transaction(async (tx) => {
      await this.require(tx, id);
      const data = translationData(fields);
      await slugTaken(() =>
        tx.productTranslation.upsert({ where: { productId_locale: { productId: id, locale } }, update: data, create: { productId: id, locale, ...data } }),
      );
      await tx.product.update({ where: { id }, data: { updatedAt: new Date() } });
    });
    return this.get(id);
  }

  async removeTranslation(id: string, locale: ContentLocale): Promise<AdminProduct> {
    if (locale === 'ar') throw new BadRequestException({ message: 'The Arabic text is required', code: 'arabic_required' });
    await this.transaction(async (tx) => {
      await this.require(tx, id);
      await tx.productTranslation.deleteMany({ where: { productId: id, locale } });
      await tx.product.update({ where: { id }, data: { updatedAt: new Date() } });
    });
    return this.get(id);
  }

  async publish(id: string): Promise<AdminProduct> {
    await this.require(this.prisma, id);
    const missing = await this.publishRequirements(id);
    if (missing.length > 0) {
      throw new ConflictException({ message: 'This product cannot be published yet', code: 'publish_requirements', missing });
    }
    await this.prisma.product.update({ where: { id }, data: { status: 'active', publishedAt: new Date() } });
    return this.get(id);
  }

  async archive(id: string): Promise<AdminProduct> {
    await this.require(this.prisma, id);
    await this.prisma.product.update({ where: { id }, data: { status: 'archived' } });
    return this.get(id);
  }

  /** Publishes only the products that meet the requirements and reports why the others were refused. */
  async bulkStatus(ids: readonly string[], status: ProductStatus): Promise<BulkStatusResult> {
    const live = await this.prisma.product.findMany({ where: { id: { in: [...ids] }, deletedAt: null }, select: { id: true } });
    const liveIds = new Set(live.map((product) => product.id));
    const candidates = [...new Set(ids)].filter((id) => liveIds.has(id));
    const checked = await Promise.all(
      candidates.map(async (id) => ({ id, missing: status === 'active' ? await this.publishRequirements(id) : [] })),
    );
    const accepted = checked.filter((entry) => entry.missing.length === 0).map((entry) => entry.id);
    const publishedAt = status === 'active' ? { publishedAt: new Date() } : {};
    await this.prisma.product.updateMany({ where: { id: { in: accepted } }, data: { status, ...publishedAt } });
    return { updated: accepted, refused: checked.filter((entry) => entry.missing.length > 0) };
  }

  /** Soft delete: kept for order history, hidden everywhere, and its slugs freed for reuse. */
  async remove(ids: readonly string[]): Promise<number> {
    return this.transaction(async (tx) => {
      const live = await tx.product.findMany({ where: { id: { in: [...ids] }, deletedAt: null }, select: { id: true } });
      const liveIds = live.map((product) => product.id);
      if (liveIds.length === 0) return 0;
      await tx.$executeRaw`
        UPDATE product_translations
           SET slug = slug || ${DELETED_SLUG_MARK} || product_id::text
         WHERE product_id = ANY(${liveIds}::uuid[])`;
      await tx.product.updateMany({ where: { id: { in: liveIds } }, data: { deletedAt: new Date(), status: 'archived' } });
      return liveIds.length;
    });
  }

  async removeOne(id: string): Promise<void> {
    await this.require(this.prisma, id);
    await this.remove([id]);
  }

  /** What still blocks publishing: Arabic description, a priced active variant, required attributes. */
  async publishRequirements(id: string): Promise<PublishRequirement[]> {
    const product = await this.prisma.product.findUniqueOrThrow({
      where: { id },
      select: {
        translations: { where: { locale: 'ar' }, select: { description: true } },
        variants: { where: { deletedAt: null, isActive: true, price: { gt: 0 } }, select: { id: true }, take: 1 },
        categories: { select: { categoryId: true } },
        attributeValues: {
          select: { attributeId: true, textAr: true, numberValue: true, booleanValue: true, _count: { select: { options: true } } },
        },
      },
    });
    const offered = await Promise.all(product.categories.map((link) => this.categories.attributes(link.categoryId)));
    const required = new Map(offered.flat().filter((entry) => entry.isRequired).map((entry) => [entry.attribute.id, entry.attribute.code]));
    const filled = new Set(product.attributeValues.filter(hasContent).map((value) => value.attributeId));
    const missingAttributes = [...required.entries()]
      .filter(([attributeId]) => !filled.has(attributeId))
      .map(([, code]): PublishRequirement => `attribute:${code}`)
      .toSorted();
    const hasDescription = Boolean(product.translations[0]?.description?.trim());
    return [
      ...(hasDescription ? [] : ['description' as const]),
      ...(product.variants.length > 0 ? [] : ['priced_variant' as const]),
      ...missingAttributes,
    ];
  }

  private async writeTags(tx: Tx, productId: string, names: readonly string[]): Promise<void> {
    const unique = [...new Set(names)];
    const tags = await Promise.all(unique.map((name) => tx.tag.upsert({ where: { name }, update: {}, create: { name } })));
    await tx.productTag.deleteMany({ where: { productId } });
    await tx.productTag.createMany({ data: tags.map((tag) => ({ productId, tagId: tag.id })) });
  }

  /** Replaces the categories (one primary) and drops attribute values no remaining category offers. */
  private async writeCategories(tx: Tx, productId: string, links: readonly ProductCategoryDto[]): Promise<void> {
    const categoryIds = [...new Set(links.map((link) => link.id))];
    if (categoryIds.length !== links.length) throw new BadRequestException({ message: 'A category is listed twice', code: 'duplicate_category' });
    if (links.filter((link) => link.isPrimary).length > 1) {
      throw new BadRequestException({ message: 'Only one category can be primary', code: 'several_primary' });
    }
    const categories = await tx.category.findMany({ where: { id: { in: categoryIds } }, select: { id: true, path: true } });
    if (categories.length !== categoryIds.length) throw new BadRequestException({ message: 'Unknown category', code: 'unknown_category' });
    const primaryId = links.find((link) => link.isPrimary)?.id ?? categoryIds[0];
    await tx.productCategory.deleteMany({ where: { productId } });
    await tx.productCategory.createMany({ data: categoryIds.map((categoryId) => ({ productId, categoryId, isPrimary: categoryId === primaryId })) });

    const offered = await offeredAttributeIds(tx, categories);
    await tx.productAttributeValue.deleteMany({ where: { productId, attributeId: { notIn: [...offered] } } });
  }

  private async writeRelated(tx: Tx, productId: string, relatedIds: readonly string[]): Promise<void> {
    const unique = [...new Set(relatedIds)];
    if (unique.includes(productId)) throw new BadRequestException({ message: 'A product cannot be related to itself', code: 'related_self' });
    const found = await tx.product.count({ where: { id: { in: unique }, deletedAt: null } });
    if (found !== unique.length) throw new BadRequestException({ message: 'Unknown product', code: 'unknown_product' });
    await tx.relatedProduct.deleteMany({ where: { productId, kind: RELATED_KIND } });
    await tx.relatedProduct.createMany({
      data: unique.map((relatedProductId, position) => ({ productId, relatedProductId, kind: RELATED_KIND, position })),
    });
  }

  private async require(client: Tx, id: string): Promise<void> {
    const product = await client.product.findFirst({ where: { id, deletedAt: null }, select: { id: true } });
    if (!product) throw new NotFoundException('Product not found');
  }

  private async transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(work, TRANSACTION_OPTIONS);
  }
}
