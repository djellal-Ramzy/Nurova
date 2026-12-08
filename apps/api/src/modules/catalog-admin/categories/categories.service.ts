import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { CategoryAttributeView, CategoryNode, CategoryTranslationFields } from '@nuvora/contracts';
import type { Prisma } from '@nuvora/database';
import { PrismaService } from '../../../database/prisma.service.js';
import { ATTRIBUTE_INCLUDE, toAttributeView } from '../attributes/attribute-view.js';
import { conflictOnDuplicate } from '../catalog-errors.js';
import type {
  CategoryAttributeItemDto,
  CategoryTranslationDto,
  CreateCategoryDto,
  MoveCategoryDto,
  UpdateCategoryDto,
  UpdateCategoryTranslationsDto,
} from './categories.dto.js';

type Tx = Prisma.TransactionClient;
type OptionalLocale = 'fr' | 'en';

const OPTIONAL_LOCALES: readonly OptionalLocale[] = ['fr', 'en'];
const PATH_SEPARATOR = '/';
const TRANSACTION_TIMEOUT_MS = 10_000;
const TRANSACTION_OPTIONS = { timeout: TRANSACTION_TIMEOUT_MS } as const;

const CATEGORY_INCLUDE = {
  translations: true,
  _count: { select: { products: true } },
} satisfies Prisma.CategoryInclude;

type CategoryRow = Prisma.CategoryGetPayload<{ include: typeof CATEGORY_INCLUDE }>;

const slugTaken = <T>(work: () => Promise<T>): Promise<T> =>
  conflictOnDuplicate(work, 'slug_taken', 'This slug is already used in this language');

const pathOf = (parentPath: string, id: string): string => `${parentPath}${PATH_SEPARATOR}${id}`;

/** Ancestor ids from the root, then the category itself. */
const lineageOf = (path: string): string[] => path.split(PATH_SEPARATOR).filter(Boolean);

const toFields = (row: CategoryRow['translations'][number]): CategoryTranslationFields => ({
  name: row.name,
  slug: row.slug,
  description: row.description,
  seoTitle: row.seoTitle,
  seoDescription: row.seoDescription,
});

const toNode = (row: CategoryRow, children: CategoryNode[]): CategoryNode => {
  const byLocale = new Map(row.translations.map((translation) => [translation.locale, toFields(translation)]));
  const arabic = byLocale.get('ar');
  // Creation requires Arabic and updates cannot remove it.
  if (!arabic) throw new Error(`Category ${row.id} has no Arabic translation`);
  const optional = Object.fromEntries(
    OPTIONAL_LOCALES.flatMap((locale) => {
      const fields = byLocale.get(locale);
      return fields ? [[locale, fields]] : [];
    }),
  );
  return {
    id: row.id,
    parentId: row.parentId,
    path: row.path,
    position: row.position,
    isActive: row.isActive,
    imageUrl: row.imageUrl,
    translations: { ar: arabic, ...optional },
    productCount: row._count.products,
    children,
  };
};

const translationData = (fields: CategoryTranslationDto) => ({
  name: fields.name,
  slug: fields.slug,
  description: fields.description ?? null,
  seoTitle: fields.seoTitle ?? null,
  seoDescription: fields.seoDescription ?? null,
});

/**
 * The category tree. `path` holds the ancestor ids, so renaming never
 * touches it and a subtree is every row whose path starts with the parent's.
 */
@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  async tree(): Promise<CategoryNode[]> {
    const rows = await this.prisma.category.findMany({ include: CATEGORY_INCLUDE, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }] });
    const byParent = rows.reduce((groups, row) => {
      groups.set(row.parentId, [...(groups.get(row.parentId) ?? []), row]);
      return groups;
    }, new Map<string | null, CategoryRow[]>());
    const build = (row: CategoryRow): CategoryNode => toNode(row, (byParent.get(row.id) ?? []).map(build));
    return (byParent.get(null) ?? []).map(build);
  }

  async create(input: CreateCategoryDto): Promise<CategoryNode> {
    const id = await this.transaction(async (tx) => {
      const parentPath = input.parentId ? (await this.require(tx, input.parentId)).path : '';
      const translations = [
        { locale: 'ar', ...translationData(input.translations.ar) },
        ...OPTIONAL_LOCALES.flatMap((locale) => {
          const fields = input.translations[locale];
          return fields ? [{ locale, ...translationData(fields) }] : [];
        }),
      ];
      const created = await slugTaken(() =>
        tx.category.create({
        data: {
          parentId: input.parentId ?? null,
          path: '',
          position: input.position ?? 0,
          isActive: input.isActive ?? true,
          imageUrl: input.imageUrl ?? null,
          translations: { create: translations },
        },
      }),
      );
      await tx.category.update({ where: { id: created.id }, data: { path: pathOf(parentPath, created.id) } });
      return created.id;
    });
    return this.node(id);
  }

  async update(id: string, input: UpdateCategoryDto): Promise<CategoryNode> {
    await this.transaction(async (tx) => {
      await this.require(tx, id);
      await tx.category.update({
        where: { id },
        data: { position: input.position, isActive: input.isActive, imageUrl: input.imageUrl },
      });
      if (input.translations) await this.writeTranslations(tx, id, input.translations);
    });
    return this.node(id);
  }

  async move(id: string, input: MoveCategoryDto): Promise<CategoryNode> {
    await this.transaction(async (tx) => {
      const category = await this.require(tx, id);
      const parentPath = input.parentId ? (await this.require(tx, input.parentId)).path : '';
      if (lineageOf(parentPath).includes(id)) {
        throw new ConflictException({ message: 'A category cannot move under itself or its descendants', code: 'category_cycle' });
      }
      await this.rebase(tx, category.path, pathOf(parentPath, id));
      await tx.category.update({ where: { id }, data: { parentId: input.parentId, position: input.position } });
    });
    return this.node(id);
  }

  /** Refuses a category with children or products, unless `force`: children move up, products lose the link. */
  async remove(id: string, force: boolean): Promise<void> {
    await this.transaction(async (tx) => {
      const category = await this.require(tx, id);
      const [children, products] = await Promise.all([
        tx.category.findMany({ where: { parentId: id }, select: { id: true, path: true } }),
        tx.productCategory.count({ where: { categoryId: id } }),
      ]);
      const isEmpty = children.length === 0 && products === 0;
      if (!isEmpty && !force) {
        throw new ConflictException({ message: 'This category has sub-categories or products', code: 'category_not_empty' });
      }
      const parentPath = category.path.slice(0, category.path.length - pathOf('', id).length);
      await Promise.all(children.map((child) => this.rebase(tx, child.path, pathOf(parentPath, child.id))));
      await tx.category.updateMany({ where: { parentId: id }, data: { parentId: category.parentId } });
      await tx.category.delete({ where: { id } });
    });
  }

  /** Its own attributes and those of its ancestors; the nearest setting wins, ancestors' first. */
  async attributes(id: string): Promise<CategoryAttributeView[]> {
    const category = await this.require(this.prisma, id);
    // The category itself counts even if its path were never written.
    const lineage = [...new Set([...lineageOf(category.path), id])];
    const links = await this.prisma.categoryAttribute.findMany({
      where: { categoryId: { in: lineage } },
      include: { attribute: { include: ATTRIBUTE_INCLUDE } },
    });
    const ordered = links.toSorted(
      (a, b) => lineage.indexOf(a.categoryId) - lineage.indexOf(b.categoryId) || a.position - b.position || a.attribute.code.localeCompare(b.attribute.code),
    );
    const nearest = ordered.reduce((byAttribute, link) => byAttribute.set(link.attributeId, link), new Map<string, (typeof ordered)[number]>());
    return [...nearest.values()].map((link) => ({
      attribute: toAttributeView(link.attribute),
      isRequired: link.isRequired,
      position: link.position,
      inheritedFrom: link.categoryId === id ? null : link.categoryId,
    }));
  }

  /** Replaces the attributes the category itself offers. */
  async setAttributes(id: string, items: CategoryAttributeItemDto[]): Promise<CategoryAttributeView[]> {
    const attributeIds = [...new Set(items.map((item) => item.attributeId))];
    if (attributeIds.length !== items.length) {
      throw new BadRequestException({ message: 'An attribute is listed twice', code: 'duplicate_attribute' });
    }
    await this.transaction(async (tx) => {
      await this.require(tx, id);
      const known = await tx.attributeDefinition.count({ where: { id: { in: attributeIds } } });
      if (known !== attributeIds.length) throw new BadRequestException({ message: 'Unknown attribute', code: 'unknown_attribute' });
      await tx.categoryAttribute.deleteMany({ where: { categoryId: id } });
      await tx.categoryAttribute.createMany({
        data: items.map((item) => ({ categoryId: id, attributeId: item.attributeId, isRequired: item.isRequired, position: item.position })),
      });
    });
    return this.attributes(id);
  }

  private async writeTranslations(tx: Tx, categoryId: string, translations: UpdateCategoryTranslationsDto): Promise<void> {
    const entries = (['ar', ...OPTIONAL_LOCALES] as const).flatMap((locale) => {
      const value = translations[locale];
      return value === undefined ? [] : [{ locale, value }];
    });
    await entries.reduce<Promise<void>>(async (previous, { locale, value }) => {
      await previous;
      const key = { categoryId_locale: { categoryId, locale } };
      if (value === null) {
        await tx.categoryTranslation.deleteMany({ where: { categoryId, locale } });
        return;
      }
      const data = translationData(value);
      await slugTaken(() => tx.categoryTranslation.upsert({ where: key, update: data, create: { categoryId, locale, ...data } }));
    }, Promise.resolve());
  }

  /** Rewrites the path of a category and its whole subtree from `oldPath` to `newPath`. */
  private async rebase(tx: Tx, oldPath: string, newPath: string): Promise<void> {
    await tx.$executeRaw`
      UPDATE categories
         SET path = ${newPath}::text || substr(path, ${oldPath.length + 1}::int), updated_at = now()
       WHERE path = ${oldPath}::text OR starts_with(path, ${oldPath + PATH_SEPARATOR}::text)`;
  }

  private async require(client: Tx, id: string): Promise<{ id: string; path: string; parentId: string | null }> {
    const category = await client.category.findUnique({ where: { id }, select: { id: true, path: true, parentId: true } });
    if (!category) throw new NotFoundException('Category not found');
    return category;
  }

  /** One category, without its children. */
  async node(id: string): Promise<CategoryNode> {
    const row = await this.prisma.category.findUniqueOrThrow({ where: { id }, include: CATEGORY_INCLUDE });
    return toNode(row, []);
  }

  private async transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(work, TRANSACTION_OPTIONS);
  }
}
