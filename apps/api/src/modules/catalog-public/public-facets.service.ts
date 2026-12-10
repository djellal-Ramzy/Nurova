import { Injectable } from '@nestjs/common';
import type { AttributeKind, ContentLocaleKey, PublicFacets, PublicFilter } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { PrismaService } from '../../database/prisma.service.js';
import { CatalogFiltersService, conditionsWithout, variantCarries, variantOptionsCondition, type CatalogFilters, type FilterGroupKey } from './catalog-filters.js';
import { pickRow } from './localize.js';
import { filteredProductsSql, VARIANT_AVAILABLE } from './product-cards.service.js';
import { FILTER_INCLUDE, filterOf, PublicCategoriesService } from './public-categories.service.js';
import type { PublicFilterQuery } from './public-query.dto.js';
import { onSaleCondition } from './sale-of.js';

/** Attribute kinds a shopper filters by ticking values; number and text attributes are not faceted. */
const FACETED_KINDS: readonly AttributeKind[] = ['select', 'multiselect', 'boolean'];

/** A variant-option group is offered only when at least this many products of its base set carry it. */
const MIN_GROUP_PRODUCTS = 2;

/** The value a yes/no attribute is filtered on (filter=washable:true); it has no label of its own. */
const BOOLEAN_CHOICE = { code: 'true', label: '' };

/** Prices are answered with two decimals, like every other price. */
const PRICE_DECIMALS = 2;

const EMPTY_FACETS: PublicFacets = { total: 0, price: null, categories: [], attributes: [], variantOptions: [], inStock: 0, onSale: 0 };

/** An option name in the visitor's language, then Arabic, then the technical name (as `pick`). */
const OPTION_NAME: Readonly<Record<ContentLocaleKey, Prisma.Sql>> = {
  ar: Prisma.sql`coalesce(po.name_ar, po.name)`,
  fr: Prisma.sql`coalesce(po.name_fr, po.name_ar, po.name)`,
  en: Prisma.sql`coalesce(po.name_en, po.name_ar, po.name)`,
};

/** An option value in the visitor's language, then Arabic, then the technical value. */
const OPTION_VALUE: Readonly<Record<ContentLocaleKey, Prisma.Sql>> = {
  ar: Prisma.sql`coalesce(pov.value_ar, pov.value)`,
  fr: Prisma.sql`coalesce(pov.value_fr, pov.value_ar, pov.value)`,
  en: Prisma.sql`coalesce(pov.value_en, pov.value_ar, pov.value)`,
};

type Count = { key: string; count: number };

/** An option name carried in a base set: its most common label and how many products carry it. */
type NameRow = { key: string; label: string; products: number; position: number };

/** An option value with the products counted for it, its most common label and swatch. */
type ValueRow = { key: string; value: string; label: string; swatchHex: string | null; count: number; position: number };

type OptionRows = { names: NameRow[]; values: ValueRow[] };

type Extra = { where?: readonly Prisma.Sql[]; having?: readonly Prisma.Sql[] };

type AttributeFacet = PublicFacets['attributes'][number];
type VariantFacet = PublicFacets['variantOptions'][number] & { position: number };

const allOf = (conditions: readonly Prisma.Sql[]): Prisma.Sql => (conditions.length === 0 ? Prisma.sql`TRUE` : Prisma.join(conditions, ' AND '));

const countOf = (rows: readonly Count[], key: string): number => rows.find((row) => row.key === key)?.count ?? 0;

const byPosition = <T extends { position: number }>(a: T, b: T, keyOf: (row: T) => string): number => a.position - b.position || keyOf(a).localeCompare(keyOf(b));

/**
 * Filter counts for the shop: for the filters of the product list, how many
 * products each choice would leave. Each group is counted with every other
 * group applied but not its own (a chosen size keeps the other sizes
 * countable), over the same product set as the list.
 */
@Injectable()
export class PublicFacetsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly filters: CatalogFiltersService,
    private readonly categories: PublicCategoriesService,
  ) {}

  async facets(query: PublicFilterQuery): Promise<PublicFacets> {
    const locale = query.locale ?? 'ar';
    const filters = await this.filters.build(query, locale);
    if (filters.empty) return EMPTY_FACETS;
    const withOptions = filters.options.size > 0 ? [variantOptionsCondition(filters.options, true)] : [];
    const [total, price, categories, attributes, variantOptions, inStock, onSale] = await Promise.all([
      this.count(this.products(locale, filters)),
      this.price(locale, filters),
      this.categoryCounts(locale, filters),
      this.attributeGroups(locale, filters),
      this.variantGroups(locale, filters),
      // In stock with options chosen: the variant carrying them must be available.
      this.count(this.products(locale, filters, 'inStock', { where: withOptions, having: [Prisma.sql`s.available`] })),
      this.count(this.products(locale, filters, 'onSale', { where: [onSaleCondition(filters.campaigns)] })),
    ]);
    return { total, price, categories, attributes, variantOptions, inStock, onSale };
  }

  /** The rows "s" matching every filter but `group`'s, and `extra`. */
  private products(locale: ContentLocaleKey, filters: CatalogFilters, group?: FilterGroupKey, extra: Extra = {}): Prisma.Sql {
    const { where, having } = conditionsWithout(filters, group);
    return filteredProductsSql(locale, filters.campaigns, [...where, ...(extra.where ?? [])], [...having, ...(extra.having ?? [])]);
  }

  private async count(products: Prisma.Sql): Promise<number> {
    const [row] = await this.prisma.$queryRaw<Count[]>`WITH s AS (${products}) SELECT '' AS key, count(*)::int AS count FROM s`;
    return row.count;
  }

  /** The range of the price customers pay, over every filter but the price range. */
  private async price(locale: ContentLocaleKey, filters: CatalogFilters): Promise<PublicFacets['price']> {
    const [row] = await this.prisma.$queryRaw<{ min: string | null; max: string | null }[]>`
      WITH s AS (${this.products(locale, filters, 'price')})
      SELECT round(min(s.pay_min), ${PRICE_DECIMALS}::int)::text AS min, round(max(s.pay_min), ${PRICE_DECIMALS}::int)::text AS max FROM s`;
    return row.min === null || row.max === null ? null : { min: row.min, max: row.max };
  }

  /** Active children of the chosen category (roots without one), each counting the products in it or below. */
  private async categoryCounts(locale: ContentLocaleKey, filters: CatalogFilters): Promise<PublicFacets['categories']> {
    const rows = await this.prisma.category.findMany({
      where: { parentId: filters.category?.id ?? null, isActive: true },
      select: { id: true, translations: true },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    if (rows.length === 0) return [];
    const counts = await this.prisma.$queryRaw<Count[]>`
      WITH s AS (${this.products(locale, filters, 'category')})
      SELECT c.id::text AS key, count(DISTINCT s.id)::int AS count
        FROM categories c
        JOIN categories below ON below.id = c.id OR starts_with(below.path, c.path || '/')
        JOIN product_categories pc ON pc.category_id = below.id
        JOIN s ON s.id = pc.product_id
       WHERE c.id = ANY(${rows.map((row) => row.id)}::uuid[])
       GROUP BY c.id`;
    return rows.flatMap((row) => {
      const chosen = pickRow(locale, row.translations);
      return chosen ? [{ slug: chosen.row.slug, name: chosen.row.name, count: countOf(counts, row.id) }] : [];
    });
  }

  /** On a category its lineage attributes, else every active filterable attribute; option and yes/no kinds only. */
  private async attributeGroups(locale: ContentLocaleKey, filters: CatalogFilters): Promise<AttributeFacet[]> {
    const offered = filters.category
      ? await this.categories.lineageFilters(filters.category, locale)
      : (
          await this.prisma.attributeDefinition.findMany({
            where: { filterable: true, isActive: true, kind: { in: [...FACETED_KINDS] } },
            include: FILTER_INCLUDE,
            orderBy: [{ position: 'asc' }, { code: 'asc' }],
          })
        ).map((attribute) => filterOf(attribute, locale));
    const groups = await Promise.all(offered.filter((filter) => FACETED_KINDS.includes(filter.kind)).map((filter) => this.attributeGroup(locale, filters, filter)));
    return groups.flatMap((group) => (group ? [group] : []));
  }

  /** One attribute's options with their counts; null when none counts and none is chosen. */
  private async attributeGroup(locale: ContentLocaleKey, filters: CatalogFilters, filter: PublicFilter): Promise<AttributeFacet | null> {
    const group: FilterGroupKey = `attr:${filter.code}`;
    const counts = await this.prisma.$queryRaw<Count[]>`
      WITH s AS (${this.products(locale, filters, group)})
      SELECT coalesce(ao.code, pav.boolean_value::text) AS key, count(DISTINCT s.id)::int AS count
        FROM s
        JOIN product_attribute_values pav ON pav.product_id = s.id
        JOIN attribute_definitions ad ON ad.id = pav.attribute_id AND ad.code = ${filter.code}
        LEFT JOIN product_attribute_value_options pavo ON pavo.value_id = pav.id
        LEFT JOIN attribute_options ao ON ao.id = pavo.option_id
       GROUP BY 1`;
    const choices = filter.kind === 'boolean' ? [BOOLEAN_CHOICE] : filter.options;
    const options = choices.map((choice) => ({ ...choice, count: countOf(counts, choice.code) }));
    if (!filters.where.has(group) && options.every((option) => option.count === 0)) return null;
    return { code: filter.code, label: filter.label, kind: filter.kind, unit: filter.unit, options };
  }

  /**
   * Variant-option groups: the groups nobody chose are counted together over
   * every filter; each chosen group over every filter but its own.
   */
  private async variantGroups(locale: ContentLocaleKey, filters: CatalogFilters): Promise<PublicFacets['variantOptions']> {
    const chosen = [...filters.options.keys()];
    const [open, ...closed] = await Promise.all([this.optionRows(locale, filters), ...chosen.map((key) => this.optionRows(locale, filters, key))]);
    const groups = [open, ...closed]
      .flatMap((rows) => this.groupsOf(filters, rows))
      .toSorted((a, b) => byPosition(a, b, (group) => group.name))
      .map(({ position: _position, ...group }) => group);
    // A chosen option no product of its base set carries still gets a group, so the choice can be cleared.
    const uncarried = [...filters.options]
      .filter(([key]) => !groups.some((group) => group.name === key))
      .map(([key, values]) => ({ name: key, label: key, values: values.map((value) => ({ code: value, label: value, swatchHex: null, count: 0 })) }));
    return [...groups, ...uncarried];
  }

  /** Name and value rows of the option `key` (of every unchosen option without it). */
  private async optionRows(locale: ContentLocaleKey, filters: CatalogFilters, key?: string): Promise<OptionRows> {
    const chosen = [...filters.options.keys()];
    const products = this.products(locale, filters, key === undefined ? undefined : `option:${key}`);
    const named =
      key === undefined
        ? Prisma.sql`lower(trim(po.name)) <> ALL(${chosen}::text[])`
        : Prisma.sql`lower(trim(po.name)) = ${key}`;
    // The counted variant carries the value and every other chosen option, and can be bought when in stock is on.
    const carried = [...filters.options].filter(([other]) => other !== key).map(([other, values]) => variantCarries(other, values));
    const onVariant = allOf([named, ...carried, ...(filters.inStock ? [VARIANT_AVAILABLE] : [])]);
    const [names, values] = await Promise.all([
      this.prisma.$queryRaw<NameRow[]>`
        WITH s AS (${products}),
        named AS (
          SELECT DISTINCT ON (lower(trim(po.name)), s.id)
                 lower(trim(po.name)) AS key, ${OPTION_NAME[locale]} AS label, po.position, pr.created_at
            FROM s
            JOIN products pr ON pr.id = s.id
            JOIN product_options po ON po.product_id = s.id
           WHERE ${named}
           ORDER BY lower(trim(po.name)), s.id, po.position),
        labels AS (SELECT key, label, count(*) AS n, min(created_at) AS first, min(position) AS position FROM named GROUP BY key, label)
        SELECT DISTINCT ON (key) key, label,
               (sum(n) OVER (PARTITION BY key))::int AS products,
               (min(position) OVER (PARTITION BY key))::int AS position
          FROM labels
         ORDER BY key, n DESC, first`,
      this.prisma.$queryRaw<ValueRow[]>`
        WITH s AS (${products}),
        hits AS (
          SELECT DISTINCT ON (lower(trim(po.name)), lower(trim(pov.value)), s.id)
                 lower(trim(po.name)) AS key, lower(trim(pov.value)) AS value, ${OPTION_VALUE[locale]} AS label,
                 pov.swatch_hex AS swatch, pov.position, pr.created_at
            FROM s
            JOIN products pr ON pr.id = s.id
            JOIN product_variants v ON v.product_id = s.id AND v.deleted_at IS NULL AND v.is_active
            LEFT JOIN inventory_items i ON i.variant_id = v.id
                  AND i.location_id = (SELECT id FROM inventory_locations WHERE code = 'MAIN')
            JOIN variant_option_values vov ON vov.variant_id = v.id
            JOIN product_option_values pov ON pov.id = vov.option_value_id
            JOIN product_options po ON po.id = pov.option_id
           WHERE ${onVariant}
           ORDER BY lower(trim(po.name)), lower(trim(pov.value)), s.id, pov.position),
        labels AS (SELECT key, value, label, count(*) AS n, min(created_at) AS first FROM hits GROUP BY key, value, label),
        swatches AS (SELECT key, value, swatch, count(*) AS n, min(created_at) AS first FROM hits WHERE swatch IS NOT NULL GROUP BY key, value, swatch)
        SELECT t.key, t.value, t.count, t.position,
               (SELECT l.label FROM labels l WHERE l.key = t.key AND l.value = t.value ORDER BY l.n DESC, l.first LIMIT 1) AS label,
               (SELECT w.swatch FROM swatches w WHERE w.key = t.key AND w.value = t.value ORDER BY w.n DESC, w.first LIMIT 1) AS "swatchHex"
          FROM (SELECT key, value, count(*)::int AS count, min(position)::int AS position FROM hits GROUP BY key, value) t`,
    ]);
    return { names, values };
  }

  /**
   * The groups of one query: kept when chosen, or when carried by enough
   * products with a value above 0. A chosen value nothing carries is kept at 0.
   */
  private groupsOf(filters: CatalogFilters, { names, values }: OptionRows): VariantFacet[] {
    return names.flatMap((name) => {
      const counted = values
        .filter((row) => row.key === name.key)
        .toSorted((a, b) => byPosition(a, b, (row) => row.value))
        .map((row) => ({ code: row.value, label: row.label, swatchHex: row.swatchHex, count: row.count }));
      const chosen = filters.options.get(name.key);
      if (!chosen && (name.products < MIN_GROUP_PRODUCTS || counted.length === 0)) return [];
      const missing = (chosen ?? []).filter((value) => !counted.some((row) => row.code === value)).map((value) => ({ code: value, label: value, swatchHex: null, count: 0 }));
      return [{ name: name.key, label: name.label, values: [...counted, ...missing], position: name.position }];
    });
  }
}
