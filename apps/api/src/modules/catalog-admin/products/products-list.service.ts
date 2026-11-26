import { Injectable } from '@nestjs/common';
import type { AdminProductsPage, ProductSort, StockFilter } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { PrismaService } from '../../../database/prisma.service.js';
import { DEFAULT_PAGE_SIZE, type ProductsQuery } from './products.dto.js';
import { toStatus } from './product-view.js';

type ListRow = {
  id: string;
  status: string;
  title: string;
  slug: string;
  thumbnailUrl: string | null;
  typeName: string | null;
  brand: string | null;
  variantCount: number;
  available: number;
  priceMin: string | null;
  priceMax: string | null;
  publishedAt: Date | null;
  updatedAt: Date;
  total: number;
};

const SORT_COLUMNS: Readonly<Record<ProductSort, Prisma.Sql>> = {
  updated: Prisma.sql`p.updated_at`,
  created: Prisma.sql`p.created_at`,
  title: Prisma.sql`t.title`,
  price: Prisma.sql`s.price_min`,
  stock: Prisma.sql`s.available`,
};

const DIRECTIONS = { asc: Prisma.sql`ASC`, desc: Prisma.sql`DESC` } as const;

/** Untracked variants count as in stock: nothing limits how many can be sold. */
const STOCK_CONDITIONS: Readonly<Record<StockFilter, Prisma.Sql>> = {
  in: Prisma.sql`(s.available > 0 OR s.has_untracked)`,
  low: Prisma.sql`(s.available > 0 AND s.has_low)`,
  out: Prisma.sql`(s.available <= 0 AND NOT s.has_untracked)`,
};

const TRUE = Prisma.sql`TRUE`;

// One LIKE special character: backslash, percent or underscore. In "50%_off\" it finds "%", "_" and "\"; "abc" has none.
// https://regex101.com/?flavor=javascript&regex=%5B%5C%5C%25_%5D&flags=g&testString=50%25_off%5C%0Aabc
const LIKE_SPECIAL = /[\\%_]/g;

/** Escapes LIKE wildcards so a search for "50%" means those characters. */
const escapeLike = (value: string): string => value.replace(LIKE_SPECIAL, (character) => `\\${character}`);

const and = (conditions: Prisma.Sql[]): Prisma.Sql => (conditions.length === 0 ? TRUE : Prisma.join(conditions, ' AND '));

const productConditions = (query: ProductsQuery): Prisma.Sql[] => {
  const conditions: Prisma.Sql[] = [Prisma.sql`p.deleted_at IS NULL`];
  if (query.status) conditions.push(Prisma.sql`p.status = ${query.status}`);
  if (query.typeName) conditions.push(Prisma.sql`p.type_name = ${query.typeName}`);
  if (query.brand) conditions.push(Prisma.sql`p.brand = ${query.brand}`);
  if (query.tag) {
    conditions.push(Prisma.sql`EXISTS (SELECT 1 FROM product_tags pt JOIN tags tg ON tg.id = pt.tag_id WHERE pt.product_id = p.id AND tg.name = ${query.tag})`);
  }
  if (query.categoryId) {
    conditions.push(Prisma.sql`EXISTS (
      SELECT 1 FROM product_categories pc JOIN categories c ON c.id = pc.category_id
       WHERE pc.product_id = p.id
         AND (c.id = ${query.categoryId}::uuid
              OR starts_with(c.path, (SELECT path FROM categories WHERE id = ${query.categoryId}::uuid) || '/')))`);
  }
  if (query.q) {
    const pattern = `%${escapeLike(query.q)}%`;
    conditions.push(Prisma.sql`(
      EXISTS (SELECT 1 FROM product_translations st
               WHERE st.product_id = p.id
                 AND (st.search_vector @@ plainto_tsquery('nuvora_search', normalize_search_text(${query.q}))
                      OR normalize_search_text(st.title) LIKE '%' || normalize_search_text(${escapeLike(query.q)}) || '%'))
      OR EXISTS (SELECT 1 FROM product_variants sv
                  WHERE sv.product_id = p.id AND sv.deleted_at IS NULL
                    AND (sv.sku ILIKE ${pattern} OR sv.barcode = ${query.q})))`);
  }
  return conditions;
};

const resultConditions = (query: ProductsQuery): Prisma.Sql[] => {
  const conditions: Prisma.Sql[] = [];
  if (query.stock) conditions.push(STOCK_CONDITIONS[query.stock]);
  // A product matches a price range when some of its variants fall inside it.
  if (query.priceMin !== undefined) conditions.push(Prisma.sql`s.price_max >= ${query.priceMin}`);
  if (query.priceMax !== undefined) conditions.push(Prisma.sql`s.price_min <= ${query.priceMax}`);
  return conditions;
};

/** The back-office product list: one query with per-product variant and stock aggregates. */
@Injectable()
export class ProductsListService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: ProductsQuery): Promise<AdminProductsPage> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
    const sort = SORT_COLUMNS[query.sort ?? 'updated'];
    const direction = DIRECTIONS[query.order ?? 'desc'];
    const rows = await this.prisma.$queryRaw<ListRow[]>`
      WITH stats AS (
        SELECT p.id,
               count(v.id)::int AS variant_count,
               min(v.price) AS price_min,
               max(v.price) AS price_max,
               coalesce(sum(i.available) FILTER (WHERE v.track_inventory), 0)::int AS available,
               coalesce(bool_or(NOT v.track_inventory), false) AS has_untracked,
               coalesce(bool_or(v.track_inventory AND i.low_stock_threshold IS NOT NULL AND i.available <= i.low_stock_threshold), false) AS has_low
          FROM products p
          LEFT JOIN product_variants v ON v.product_id = p.id AND v.deleted_at IS NULL
          LEFT JOIN inventory_items i ON i.variant_id = v.id
                AND i.location_id = (SELECT id FROM inventory_locations WHERE code = 'MAIN')
         WHERE ${and(productConditions(query))}
         GROUP BY p.id)
      SELECT p.id, p.status, t.title, t.slug,
             (SELECT m.url FROM product_media m
               WHERE m.product_id = p.id AND m.kind = 'image'
               ORDER BY m.position, m.created_at LIMIT 1) AS "thumbnailUrl",
             p.type_name AS "typeName", p.brand,
             s.variant_count AS "variantCount", s.available,
             s.price_min::text AS "priceMin", s.price_max::text AS "priceMax",
             p.published_at AS "publishedAt", p.updated_at AS "updatedAt",
             count(*) OVER ()::int AS total
        FROM stats s
        JOIN products p ON p.id = s.id
        JOIN product_translations t ON t.product_id = p.id AND t.locale = 'ar'
       WHERE ${and(resultConditions(query))}
       ORDER BY ${sort} ${direction} NULLS LAST, p.id
       LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;
    return {
      items: rows.map((row) => ({
        id: row.id,
        status: toStatus(row.status),
        title: row.title,
        slug: row.slug,
        thumbnailUrl: row.thumbnailUrl,
        typeName: row.typeName,
        brand: row.brand,
        variantCount: row.variantCount,
        available: row.available,
        priceMin: row.priceMin,
        priceMax: row.priceMax,
        publishedAt: row.publishedAt?.toISOString() ?? null,
        updatedAt: row.updatedAt.toISOString(),
      })),
      total: rows[0]?.total ?? 0,
      page,
      pageSize,
    };
  }
}
