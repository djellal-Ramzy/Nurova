import { Injectable } from '@nestjs/common';
import type { ContentLocaleKey } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { PrismaService } from '../../database/prisma.service.js';
import { DiscountLookupService } from '../discounts/discount-lookup.service.js';
import type { CampaignRule } from '../discounts/discount-rules.js';
import { VARIANT_AVAILABLE } from './product-cards.service.js';
import { PublicCategoriesService } from './public-categories.service.js';
import type { PublicFilterQuery } from './public-query.dto.js';
import { coveredBy, onSaleCondition } from './sale-of.js';

const FILTER_SEPARATOR = ':';
const OPTION_GROUP_PREFIX = 'option:';

// One LIKE special character: backslash, percent or underscore. In "50%_off\" it finds "%", "_" and "\"; "abc" has none.
// https://regex101.com/?flavor=javascript&regex=%5B%5C%5C%25_%5D&flags=g&testString=50%25_off%5C%0Aabc
const LIKE_SPECIAL = /[\\%_]/g;

const escapeLike = (value: string): string => value.replace(LIKE_SPECIAL, (character) => `\\${character}`);

export type FilterGroupKey = 'category' | 'price' | 'inStock' | 'onSale' | `attr:${string}` | `option:${string}`;

export type CatalogFilters = {
  /** Always applied: scope (q, campaign), never excluded by a facet. Empty-result short-circuit when the campaign or category is unknown. */
  base: Prisma.Sql[];
  /** Conditions on "p" per group (category, onSale, attr:*); option groups are not here. */
  where: ReadonlyMap<FilterGroupKey, Prisma.Sql>;
  /** Chosen variant options by key, and whether inStock is on: the variant condition is rebuilt from these. */
  options: ReadonlyMap<string, readonly string[]>;
  inStock: boolean;
  /** Conditions on the aggregates "s" per group (price on s.pay_min, inStock on s.available). */
  having: ReadonlyMap<FilterGroupKey, Prisma.Sql>;
  campaigns: readonly CampaignRule[];
  /** The category scope, when one is chosen and active. */
  category: { id: string; path: string } | null;
  empty: boolean;
};

/** A chosen option's name and value as the database keys them. */
type OptionPair = readonly [name: string, value: string];

/** Splits each "name:value" at its first colon, text left as typed (the database keys it, see `keyOptions`). */
export const splitOptions = (options: readonly string[]): { names: string[]; values: string[] } => ({
  names: options.map((option) => option.slice(0, option.indexOf(FILTER_SEPARATOR))),
  values: options.map((option) => option.slice(option.indexOf(FILTER_SEPARATOR) + FILTER_SEPARATOR.length)),
});

/** Chosen options by key from keyed pairs: (size, m) → size → ["m"]; repeated values are kept once. */
export const groupOptions = (pairs: readonly OptionPair[]): Map<string, string[]> =>
  pairs.reduce((groups, [name, value]) => {
    const known = groups.get(name) ?? [];
    return groups.set(name, known.includes(value) ? known : [...known, value]);
  }, new Map<string, string[]>());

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

/** The variant "v" carries one of `values` for the option named `key`. */
export const variantCarries = (key: string, values: readonly string[]): Prisma.Sql => Prisma.sql`EXISTS (
  SELECT 1 FROM variant_option_values vov
    JOIN product_option_values pov ON pov.id = vov.option_value_id
    JOIN product_options po ON po.id = pov.option_id
   WHERE vov.variant_id = v.id
     AND lower(trim(po.name)) = ${key}
     AND lower(trim(pov.value)) = ANY(${[...values]}::text[]))`;

/**
 * One active, non-deleted variant of "p" carries a chosen value of every
 * option group (but `except`), and can be bought now when `inStock`.
 */
export const variantOptionsCondition = (chosen: ReadonlyMap<string, readonly string[]>, inStock: boolean, except?: string): Prisma.Sql => {
  const carried = [...chosen].filter(([key]) => key !== except).map(([key, values]) => variantCarries(key, values));
  const conditions = [...carried, ...(inStock ? [VARIANT_AVAILABLE] : [])];
  return Prisma.sql`EXISTS (
    SELECT 1 FROM product_variants v
      LEFT JOIN inventory_items i ON i.variant_id = v.id
            AND i.location_id = (SELECT id FROM inventory_locations WHERE code = 'MAIN')
     WHERE v.product_id = p.id AND v.deleted_at IS NULL AND v.is_active
       ${conditions.length === 0 ? Prisma.empty : Prisma.sql`AND ${Prisma.join(conditions, ' AND ')}`})`;
};

const withoutKey = (conditions: ReadonlyMap<FilterGroupKey, Prisma.Sql>, group?: FilterGroupKey): Prisma.Sql[] =>
  [...conditions].filter(([key]) => key !== group).map(([, condition]) => condition);

/** The conditions of every group but `group` (all of them without it), plus the base scope. */
export const conditionsWithout = (filters: CatalogFilters, group?: FilterGroupKey): { where: Prisma.Sql[]; having: Prisma.Sql[] } => {
  const except = group?.startsWith(OPTION_GROUP_PREFIX) ? group.slice(OPTION_GROUP_PREFIX.length) : undefined;
  const variants = filters.options.size > 0 ? [variantOptionsCondition(filters.options, filters.inStock && group !== 'inStock', except)] : [];
  return { where: [...filters.base, ...withoutKey(filters.where, group), ...variants], having: withoutKey(filters.having, group) };
};

const searchCondition = (q: string): Prisma.Sql => Prisma.sql`EXISTS (
  SELECT 1 FROM product_translations st
   WHERE st.product_id = p.id
     AND (st.search_vector @@ plainto_tsquery('nuvora_search', normalize_search_text(${q}))
          OR normalize_search_text(st.title) LIKE '%' || normalize_search_text(${escapeLike(q)}) || '%'))`;

const categoryCondition = (category: { id: string; path: string }): Prisma.Sql => Prisma.sql`EXISTS (
  SELECT 1 FROM product_categories pc JOIN categories c ON c.id = pc.category_id
   WHERE pc.product_id = p.id AND (c.id = ${category.id}::uuid OR starts_with(c.path, ${`${category.path}/`})))`;

const priceCondition = (min?: number, max?: number): Prisma.Sql[] => [
  ...(min === undefined ? [] : [Prisma.sql`s.pay_min >= ${min}`]),
  ...(max === undefined ? [] : [Prisma.sql`s.pay_min <= ${max}`]),
];

/** The storefront list filters as named groups, so a facet can be counted with every other group applied. */
@Injectable()
export class CatalogFiltersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly categories: PublicCategoriesService,
    private readonly discounts: DiscountLookupService,
  ) {}

  async build(query: PublicFilterQuery, locale: ContentLocaleKey): Promise<CatalogFilters> {
    const campaigns = await this.discounts.liveCampaigns(new Date());
    const category = query.category ? await this.categories.findActive(query.category, locale) : null;
    const campaign = query.campaign === undefined ? undefined : campaigns.find((rule) => rule.slug === query.campaign);
    const unknownCategory = Boolean(query.category) && !category;
    const unknownCampaign = query.campaign !== undefined && !campaign;
    const price = priceCondition(query.priceMin, query.priceMax);

    const where = new Map<FilterGroupKey, Prisma.Sql>([
      ...(category ? [['category', categoryCondition(category)] as const] : []),
      ...(query.onSale ? [['onSale', onSaleCondition(campaigns)] as const] : []),
      ...[...groupFilters(query.filter ?? [])].map(([code, values]) => [`attr:${code}`, attributeCondition(code, values)] as const),
    ]);
    const having = new Map<FilterGroupKey, Prisma.Sql>([
      ...(price.length > 0 ? [['price', Prisma.join(price, ' AND ')] as const] : []),
      ...(query.inStock ? [['inStock', Prisma.sql`s.available`] as const] : []),
    ]);
    return {
      base: [...(query.q ? [searchCondition(query.q)] : []), ...(campaign ? [coveredBy(campaign)] : [])],
      where,
      options: groupOptions(await this.keyOptions(query.option ?? [])),
      inStock: query.inStock ?? false,
      having,
      campaigns,
      category,
      empty: unknownCategory || unknownCampaign,
    };
  }

  /**
   * The chosen options keyed by the database with `lower(trim(...))`, as the
   * facets key stored names and values. JavaScript's trim (tabs, nbsp) and
   * case folding differ from the database's, so a key the facets returned
   * must be keyed here the same way to match what it counted.
   */
  private async keyOptions(options: readonly string[]): Promise<OptionPair[]> {
    if (options.length === 0) return [];
    const { names, values } = splitOptions(options);
    const rows = await this.prisma.$queryRaw<{ name: string; value: string }[]>`
      SELECT lower(trim(u.name)) AS name, lower(trim(u.value)) AS value
        FROM unnest(${names}::text[], ${values}::text[]) WITH ORDINALITY AS u(name, value, n)
       ORDER BY u.n`;
    return rows.map((row) => [row.name, row.value] as const);
  }
}
