import { Injectable, NotFoundException } from '@nestjs/common';
import type { ContentLocaleKey, PublicCategoryLink, PublicCategoryNode, PublicCategoryPage, PublicFilter } from '@nuvora/contracts';
import type { Prisma } from '@nuvora/database';
import { PrismaService } from '../../database/prisma.service.js';
import { toAttributeKind } from '../catalog-admin/attributes/attribute-view.js';
import { alternatesOf, pick, pickRow, preferLocale } from './localize.js';

const PATH_SEPARATOR = '/';

const CATEGORY_SELECT = {
  id: true,
  parentId: true,
  path: true,
  imageUrl: true,
  translations: true,
} satisfies Prisma.CategorySelect;

type CategoryRow = Prisma.CategoryGetPayload<{ select: typeof CATEGORY_SELECT }>;

/** An attribute with its options in display order, as a filter is built from it. */
export const FILTER_INCLUDE = { options: { orderBy: [{ position: 'asc' }, { code: 'asc' }] } } satisfies Prisma.AttributeDefinitionInclude;

type FilterAttribute = Prisma.AttributeDefinitionGetPayload<{ include: typeof FILTER_INCLUDE }>;

/** An attribute as the storefront filters on it, texts in `locale` (Arabic, then the code, as fallback). */
export const filterOf = (attribute: FilterAttribute, locale: ContentLocaleKey): PublicFilter => ({
  code: attribute.code,
  label: pick(locale, { ar: attribute.labelAr, fr: attribute.labelFr, en: attribute.labelEn }) ?? attribute.code,
  kind: toAttributeKind(attribute.kind),
  unit: attribute.unit,
  options: attribute.options.map((option) => ({
    code: option.code,
    label: pick(locale, { ar: option.labelAr, fr: option.labelFr, en: option.labelEn }) ?? option.code,
  })),
});

const lineageOf = (path: string): string[] => path.split(PATH_SEPARATOR).filter(Boolean);

const linkOf = (row: CategoryRow, locale: ContentLocaleKey): PublicCategoryLink | null => {
  const chosen = pickRow(locale, row.translations);
  return chosen ? { slug: chosen.row.slug, name: chosen.row.name } : null;
};

/** Active categories only; an inactive category hides its whole subtree. */
@Injectable()
export class PublicCategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  async tree(locale: ContentLocaleKey): Promise<PublicCategoryNode[]> {
    const rows = await this.prisma.category.findMany({
      where: { isActive: true },
      select: CATEGORY_SELECT,
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    const byParent = rows.reduce((groups, row) => groups.set(row.parentId, [...(groups.get(row.parentId) ?? []), row]), new Map<string | null, CategoryRow[]>());
    const build = (row: CategoryRow): PublicCategoryNode[] => {
      const chosen = pickRow(locale, row.translations);
      if (!chosen) return [];
      return [
        {
          slug: chosen.row.slug,
          name: chosen.row.name,
          contentLocale: chosen.contentLocale,
          imageUrl: row.imageUrl,
          children: (byParent.get(row.id) ?? []).flatMap(build),
        },
      ];
    };
    return (byParent.get(null) ?? []).flatMap(build);
  }

  /** An active category by its slug (requested language first, then Arabic), whose ancestors are all active too. */
  async findActive(slug: string, locale: ContentLocaleKey): Promise<{ id: string; path: string } | null> {
    const matches = await this.prisma.categoryTranslation.findMany({
      where: { slug, category: { isActive: true } },
      select: { locale: true, category: { select: { id: true, path: true } } },
    });
    const match = preferLocale(locale, matches);
    if (!match) return null;
    const lineage = lineageOf(match.category.path);
    const inactive = await this.prisma.category.count({ where: { id: { in: lineage }, isActive: false } });
    return inactive > 0 ? null : match.category;
  }

  async page(slug: string, locale: ContentLocaleKey): Promise<PublicCategoryPage> {
    const found = await this.findActive(slug, locale);
    if (!found) throw new NotFoundException('Category not found');
    const [category, children, filters] = await Promise.all([
      this.prisma.category.findUniqueOrThrow({ where: { id: found.id }, select: CATEGORY_SELECT }),
      this.prisma.category.findMany({ where: { parentId: found.id, isActive: true }, select: CATEGORY_SELECT, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] }),
      this.lineageFilters(found, locale),
    ]);
    const chosen = pickRow(locale, category.translations);
    if (!chosen) throw new NotFoundException('Category not found');
    return {
      slug,
      canonicalSlug: chosen.row.slug,
      contentLocale: chosen.contentLocale,
      indexable: chosen.contentLocale === locale,
      alternates: alternatesOf(category.translations),
      name: chosen.row.name,
      description: chosen.row.description,
      seoTitle: chosen.row.seoTitle,
      seoDescription: chosen.row.seoDescription,
      breadcrumbs: await this.breadcrumbs(found.id, locale),
      children: children.flatMap((child) => {
        const link = linkOf(child, locale);
        return link ? [link] : [];
      }),
      filters,
    };
  }

  /** The filterable attributes linked to the category or an ancestor: the root's first, each category's in its order. */
  async lineageFilters(category: { id: string; path: string }, locale: ContentLocaleKey): Promise<PublicFilter[]> {
    const lineage = lineageOf(category.path);
    const links = await this.prisma.categoryAttribute.findMany({
      where: { categoryId: { in: lineage }, attribute: { filterable: true, isActive: true } },
      include: { attribute: { include: FILTER_INCLUDE } },
    });
    return [...new Map(links.map((link) => [link.attributeId, link])).values()]
      .toSorted((a, b) => lineage.indexOf(a.categoryId) - lineage.indexOf(b.categoryId) || a.position - b.position)
      .map(({ attribute }) => filterOf(attribute, locale));
  }

  /** The category's ancestors from the root, then itself. */
  async breadcrumbs(categoryId: string, locale: ContentLocaleKey): Promise<PublicCategoryLink[]> {
    const category = await this.prisma.category.findUnique({ where: { id: categoryId }, select: { path: true } });
    if (!category) return [];
    const lineage = [...new Set([...lineageOf(category.path), categoryId])];
    const rows = await this.prisma.category.findMany({ where: { id: { in: lineage }, isActive: true }, select: CATEGORY_SELECT });
    return lineage.flatMap((id) => {
      const row = rows.find((candidate) => candidate.id === id);
      const link = row ? linkOf(row, locale) : null;
      return link ? [link] : [];
    });
  }
}
