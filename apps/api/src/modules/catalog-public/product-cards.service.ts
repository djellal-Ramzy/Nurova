import { Injectable } from '@nestjs/common';
import type { ContentLocaleKey, PublicMedia, PublicProductCard, PublicProductSort, PublicSale } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { PrismaService } from '../../database/prisma.service.js';
import { DiscountLookupService } from '../discounts/discount-lookup.service.js';
import type { CampaignRule } from '../discounts/discount-rules.js';
import { MediaStorage } from '../media/media-storage.js';
import { mediaUrlsOf } from '../media/media-urls.js';
import { pick, pickRow } from './localize.js';
import { saleOf } from './sale-of.js';

/** A product customers may see: active, published (not in the future), not deleted. */
export const VISIBLE_PRODUCT = Prisma.sql`p.status = 'active' AND p.published_at <= now() AND p.deleted_at IS NULL`;

/** A variant that can be bought now; its inventory item is joined as "i". */
export const VARIANT_AVAILABLE = Prisma.sql`(NOT v.track_inventory OR v.allow_backorder OR coalesce(i.available, 0) > 0)`;

const ORDER_BY: Readonly<Record<PublicProductSort, Prisma.Sql>> = {
  newest: Prisma.sql`s.published_at DESC`,
  price_asc: Prisma.sql`s.price_min ASC`,
  price_desc: Prisma.sql`s.price_max DESC`,
  best_selling: Prisma.sql`s.published_at DESC`, // replaced in Task 2
};

export type CardQuery = {
  /** Conditions on the product row "p". */
  where: Prisma.Sql[];
  /** Conditions on the aggregates "s" (price_min, price_max, available). */
  having: Prisma.Sql[];
  sort: PublicProductSort;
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

const and = (conditions: readonly Prisma.Sql[]): Prisma.Sql => (conditions.length === 0 ? Prisma.sql`TRUE` : Prisma.join(conditions, ' AND '));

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
    const rows = await this.prisma.$queryRaw<CardRow[]>`
      WITH s AS (
        SELECT p.id, p.published_at,
               min(v.price) AS price_min,
               max(v.price) AS price_max,
               max(v.compare_at_price) FILTER (WHERE v.compare_at_price > v.price) AS compare_at,
               (array_agg(v.compare_at_price ORDER BY v.price, v.position, v.id))[1] AS cheapest_compare_at,
               coalesce((SELECT array_agg(c.path) FROM product_categories pc JOIN categories c ON c.id = pc.category_id
                          WHERE pc.product_id = p.id), '{}') AS category_paths,
               bool_or(${VARIANT_AVAILABLE}) AS available
          FROM products p
          JOIN product_variants v ON v.product_id = p.id AND v.deleted_at IS NULL AND v.is_active
          LEFT JOIN inventory_items i ON i.variant_id = v.id
                AND i.location_id = (SELECT id FROM inventory_locations WHERE code = 'MAIN')
         WHERE ${VISIBLE_PRODUCT} AND ${and(query.where)}
         GROUP BY p.id)
      SELECT s.id, s.price_min::text AS "priceMin", s.price_max::text AS "priceMax",
             s.compare_at::text AS "compareAt", s.cheapest_compare_at::text AS "cheapestCompareAt",
             s.category_paths AS "categoryPaths", s.available, count(*) OVER ()::int AS total
        FROM s
       WHERE ${and(query.having)}
       ORDER BY ${ORDER_BY[query.sort]}, s.id
       LIMIT ${query.limit} OFFSET ${query.offset}`;
    return { cards: await this.build(locale, rows), total: rows[0]?.total ?? 0 };
  }

  private async build(locale: ContentLocaleKey, rows: readonly CardRow[]): Promise<IdentifiedCard[]> {
    const ids = rows.map((row) => row.id);
    const [translations, media, campaigns] = await Promise.all([
      this.prisma.productTranslation.findMany({ where: { productId: { in: ids } }, select: { productId: true, locale: true, title: true, slug: true } }),
      this.prisma.productMedia.findMany({ where: { productId: { in: ids }, kind: 'image' }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] }),
      this.discounts.liveCampaigns(new Date()),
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
