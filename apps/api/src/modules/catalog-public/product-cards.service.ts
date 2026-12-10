import { Injectable } from '@nestjs/common';
import type { ContentLocaleKey, PublicMedia, PublicProductCard, PublicProductSort, PublicSale } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { PrismaService } from '../../database/prisma.service.js';
import { DiscountLookupService } from '../discounts/discount-lookup.service.js';
import type { CampaignRule } from '../discounts/discount-rules.js';
import { MediaStorage } from '../media/media-storage.js';
import { mediaUrlsOf } from '../media/media-urls.js';
import { pick, pickRow } from './localize.js';
import { payablePriceSql } from './payable-price.js';
import { saleOf } from './sale-of.js';

/** A product customers may see: active, published (not in the future), not deleted. */
export const VISIBLE_PRODUCT = Prisma.sql`p.status = 'active' AND p.published_at <= now() AND p.deleted_at IS NULL`;

/** A variant that can be bought now; its inventory item is joined as "i". */
export const VARIANT_AVAILABLE = Prisma.sql`(NOT v.track_inventory OR v.allow_backorder OR coalesce(i.available, 0) > 0)`;

/** Best sellers are ranked over this many days of orders. */
export const BEST_SELLER_DAYS = 30;

/** Orders in these statuses do not count as a sale. */
export const NOT_SOLD_STATUSES = ['cancelled', 'failed_delivery', 'returning', 'returned'] as const;

/** Units sold per product in the window; joined as "sold" only for the best_selling sort. */
const SOLD_UNITS_JOIN = Prisma.sql`
  LEFT JOIN (SELECT oi.product_id, SUM(oi.quantity) AS units
               FROM order_items oi JOIN orders o ON o.id = oi.order_id
              WHERE o.created_at > now() - make_interval(days => ${BEST_SELLER_DAYS}::int)
                AND o.status NOT IN (${Prisma.join([...NOT_SOLD_STATUSES])})
              GROUP BY oi.product_id) sold ON sold.product_id = s.id`;

const ORDER_BY: Readonly<Record<PublicProductSort, Prisma.Sql>> = {
  newest: Prisma.sql`s.published_at DESC`,
  price_asc: Prisma.sql`s.pay_min ASC`,
  price_desc: Prisma.sql`s.pay_min DESC`,
  best_selling: Prisma.sql`coalesce(sold.units, 0) DESC, s.published_at DESC`,
};

export type CardQuery = {
  /** Conditions on the product row "p". */
  where: Prisma.Sql[];
  /** Conditions on the aggregates "s" (price_min, price_max, pay_min: the price on the card after live campaigns, available). */
  having: Prisma.Sql[];
  sort: PublicProductSort;
  /** When set, results come in this order of product ids instead of `sort`. */
  idOrder?: readonly string[];
  limit: number;
  offset: number;
};

type CardRow = {
  id: string;
  priceMin: string;
  priceMax: string;
  compareAt: string | null;
  cheapestCompareAt: string | null;
  categoryPaths: string[];
  available: boolean;
  total: number;
};

type IdentifiedCard = { productId: string; card: PublicProductCard };

/** The product has a text the storefront can show in `locale`: that language or the Arabic fallback (as `pickRow`). */
export const readableIn = (locale: ContentLocaleKey): Prisma.Sql => Prisma.sql`EXISTS (
  SELECT 1 FROM product_translations rt WHERE rt.product_id = p.id AND rt.locale IN (${locale}, 'ar'))`;

const and = (conditions: readonly Prisma.Sql[]): Prisma.Sql => (conditions.length === 0 ? Prisma.sql`TRUE` : Prisma.join(conditions, ' AND '));

/**
 * Visible, readable products as rows "s" (id, published_at, price_min,
 * price_max, pay_min: the card price after live campaigns, compare_at,
 * cheapest_compare_at, category_paths, available), filtered by `where` on
 * the product row "p" and `having` on "s". The product list and the
 * filter counts both select from it, so their totals cannot drift.
 */
export const filteredProductsSql = (
  locale: ContentLocaleKey,
  campaigns: readonly CampaignRule[],
  where: readonly Prisma.Sql[],
  having: readonly Prisma.Sql[],
): Prisma.Sql => Prisma.sql`
  SELECT s.* FROM (
    SELECT p.id, p.published_at,
           min(v.price) AS price_min,
           max(v.price) AS price_max,
           ${payablePriceSql(campaigns, Prisma.sql`min(v.price)`)} AS pay_min,
           max(v.compare_at_price) FILTER (WHERE v.compare_at_price > v.price) AS compare_at,
           (array_agg(v.compare_at_price ORDER BY v.price, v.position, v.id))[1] AS cheapest_compare_at,
           coalesce((SELECT array_agg(c.path) FROM product_categories pc JOIN categories c ON c.id = pc.category_id
                      WHERE pc.product_id = p.id), '{}') AS category_paths,
           bool_or(${VARIANT_AVAILABLE}) AS available
      FROM products p
      JOIN product_variants v ON v.product_id = p.id AND v.deleted_at IS NULL AND v.is_active
      LEFT JOIN inventory_items i ON i.variant_id = v.id
            AND i.location_id = (SELECT id FROM inventory_locations WHERE code = 'MAIN')
     WHERE ${VISIBLE_PRODUCT} AND ${readableIn(locale)} AND ${and(where)}
     GROUP BY p.id) s
   WHERE ${and(having)}`;

/**
 * Product cards for the storefront: prices over active variants, an
 * availability flag (never a count), the featured image, texts in the
 * requested language with the Arabic fallback.
 */
@Injectable()
export class ProductCardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: MediaStorage,
    private readonly discounts: DiscountLookupService,
  ) {}

  async query(locale: ContentLocaleKey, query: CardQuery): Promise<{ items: PublicProductCard[]; total: number }> {
    const { cards, total } = await this.run(locale, query);
    return { items: cards.map((entry) => entry.card), total };
  }

  /** Cards of those of `ids` that are visible, in the order given. */
  async byIds(locale: ContentLocaleKey, ids: readonly string[]): Promise<PublicProductCard[]> {
    if (ids.length === 0) return [];
    const { cards } = await this.run(locale, { where: [Prisma.sql`p.id = ANY(${[...ids]}::uuid[])`], having: [], sort: 'newest', limit: ids.length, offset: 0 });
    const byId = new Map(cards.map((entry) => [entry.productId, entry.card]));
    return ids.flatMap((id) => {
      const card = byId.get(id);
      return card ? [card] : [];
    });
  }

  private async run(locale: ContentLocaleKey, query: CardQuery): Promise<{ cards: IdentifiedCard[]; total: number }> {
    const campaigns = await this.discounts.liveCampaigns(new Date());
    const rows = await this.prisma.$queryRaw<CardRow[]>`
      WITH s AS (${filteredProductsSql(locale, campaigns, query.where, query.having)})
      SELECT s.id, s.price_min::text AS "priceMin", s.price_max::text AS "priceMax",
             s.compare_at::text AS "compareAt", s.cheapest_compare_at::text AS "cheapestCompareAt",
             s.category_paths AS "categoryPaths", s.available, count(*) OVER ()::int AS total
        FROM s
        ${query.sort === 'best_selling' ? SOLD_UNITS_JOIN : Prisma.empty}
       ORDER BY ${query.idOrder ? Prisma.sql`array_position(${[...query.idOrder]}::uuid[], s.id)` : ORDER_BY[query.sort]}, s.id
       LIMIT ${query.limit} OFFSET ${query.offset}`;
    return { cards: await this.build(locale, rows, campaigns), total: rows[0]?.total ?? 0 };
  }

  private async build(locale: ContentLocaleKey, rows: readonly CardRow[], campaigns: readonly CampaignRule[]): Promise<IdentifiedCard[]> {
    const ids = rows.map((row) => row.id);
    const [translations, media] = await Promise.all([
      this.prisma.productTranslation.findMany({ where: { productId: { in: ids } }, select: { productId: true, locale: true, title: true, slug: true } }),
      this.prisma.productMedia.findMany({ where: { productId: { in: ids }, kind: 'image' }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] }),
    ]);
    return rows.flatMap((row): IdentifiedCard[] => {
      const chosen = pickRow(
        locale,
        translations.filter((translation) => translation.productId === row.id),
      );
      if (!chosen) return [];
      const featured = media.find((item) => item.productId === row.id);
      const image: PublicMedia | null = featured
        ? {
            id: featured.id,
            kind: 'image',
            urls: mediaUrlsOf(this.storage, featured),
            alt: pick(locale, { ar: featured.altAr, fr: featured.altFr, en: featured.altEn }),
            width: featured.width,
            height: featured.height,
          }
        : null;
      const card: PublicProductCard = {
        slug: chosen.row.slug,
        title: chosen.row.title,
        contentLocale: chosen.contentLocale,
        priceMin: row.priceMin,
        priceMax: row.priceMax,
        compareAtPrice: row.compareAt,
        available: row.available,
        image,
        sale: this.saleOfRow(campaigns, row),
      };
      return [{ productId: row.id, card }];
    });
  }

  private saleOfRow(campaigns: readonly CampaignRule[], row: CardRow): PublicSale | null {
    return saleOf(campaigns, {
      productId: row.id,
      categoryPaths: row.categoryPaths,
      price: new Prisma.Decimal(row.priceMin),
      compareAt: row.cheapestCompareAt === null ? null : new Prisma.Decimal(row.cheapestCompareAt),
    });
  }
}
