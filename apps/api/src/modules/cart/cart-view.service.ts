import { Injectable } from '@nestjs/common';
import type { CartLine, CartLineIssue, CartView, ContentLocaleKey, PublicMedia } from '@nuvora/contracts';
import { MAX_CART_LINE_QUANTITY } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { PrismaService } from '../../database/prisma.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { MediaStorage } from '../media/media-storage.js';
import { mediaUrlsOf } from '../media/media-urls.js';
import { PricingService, pricingVariantOf } from '../pricing/pricing.service.js';
import { pick, pickRow } from '../catalog-public/localize.js';

const PRICE_DECIMALS = 2;
const ZERO = new Prisma.Decimal(0);

/** What a campaign line strikes through: the variant price, or its compare-at price when higher (spec §5). */
const struckPrice = (line: CartLine): string | null => {
  if (line.unitPrice === null) return line.compareAtPrice;
  if (line.compareAtPrice === null) return line.unitPrice;
  return Prisma.Decimal.max(line.unitPrice, line.compareAtPrice).toFixed(PRICE_DECIMALS);
};

const LINE_INCLUDE = {
  variant: {
    include: {
      image: true,
      optionValues: { include: { optionValue: { include: { option: true } } } },
      product: {
        include: {
          translations: { select: { locale: true, title: true, slug: true } },
          media: { where: { kind: 'image' }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }], take: 1 },
          quantityTiers: { select: { minQty: true, unitPrice: true, label: true, isActive: true } },
          categories: { select: { category: { select: { path: true } } } },
        },
      },
    },
  },
} satisfies Prisma.CartItemInclude;

type LineRow = Prisma.CartItemGetPayload<{ include: typeof LINE_INCLUDE }>;
type MediaRow = NonNullable<LineRow['variant']['image']>;

export const EMPTY_CART: CartView = { lines: [], itemCount: 0, subtotal: ZERO.toFixed(PRICE_DECIMALS), currency: 'DZD', hasIssues: false };

/** A variant customers can buy: live and active, of a visible product. */
export const isSellable = (variant: { deletedAt: Date | null; isActive: boolean; product: { status: string; deletedAt: Date | null; publishedAt: Date | null } }, now: Date): boolean =>
  variant.deletedAt === null &&
  variant.isActive &&
  variant.product.status === 'active' &&
  variant.product.deletedAt === null &&
  variant.product.publishedAt !== null &&
  variant.product.publishedAt <= now;

/**
 * Reads a cart as the customer sees it: live prices, every line re-checked.
 * Unsellable lines are flagged and left out of the total; lines above what
 * is available are shown reduced. Nothing is written.
 */
@Injectable()
export class CartViewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly storage: MediaStorage,
    private readonly pricing: PricingService,
  ) {}

  async view(cartId: string | null, locale: ContentLocaleKey): Promise<CartView> {
    if (!cartId) return EMPTY_CART;
    const rows = await this.prisma.cartItem.findMany({ where: { cartId }, include: LINE_INCLUDE, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const levels = await this.inventory.levels(rows.map((row) => row.variantId));
    const now = new Date();
    const entries = rows.flatMap((row) => this.line(row, levels.get(row.variantId)?.available ?? 0, locale, now).map((line) => ({ line, variant: row.variant })));
    const buyable = entries.filter((entry) => entry.line.issue !== 'unavailable');
    // Shared with checkout, so the cart total is what the order will cost before delivery.
    const priced = await this.pricing.price(
      buyable.map((entry) => ({ quantity: entry.line.quantity, variant: pricingVariantOf(entry.variant) })),
      locale,
      now,
    );
    const prices = new Map(buyable.map((entry, index) => [entry.line.id, priced.lines[index]]));
    const lines = entries.map(({ line }) => {
      const price = prices.get(line.id);
      if (!price) return line;
      const campaign = price.campaign ? { label: price.campaign.label, endsAt: price.campaign.endsAt, showCountdown: price.campaign.showCountdown, slug: price.campaign.slug } : null;
      return { ...line, unitPrice: price.unitPrice, lineTotal: price.lineTotal, campaign, compareAtPrice: campaign ? struckPrice(line) : line.compareAtPrice };
    });
    return {
      lines,
      itemCount: buyable.reduce((sum, entry) => sum + entry.line.quantity, 0),
      subtotal: priced.subtotal,
      currency: 'DZD',
      hasIssues: lines.some((line) => line.issue !== null),
    };
  }

  private line(row: LineRow, available: number, locale: ContentLocaleKey, now: Date): CartLine[] {
    const { variant } = row;
    const chosen = pickRow(locale, variant.product.translations);
    if (!chosen) return [];
    const limited = variant.trackInventory && !variant.allowBackorder;
    const cap = Math.min(MAX_CART_LINE_QUANTITY, limited ? available : MAX_CART_LINE_QUANTITY);
    const quantity = Math.min(row.quantity, cap);
    const issue = this.issueOf(isSellable(variant, now) && quantity > 0, quantity < row.quantity);
    const unavailable = issue === 'unavailable';
    const image = variant.image ?? variant.product.media[0] ?? null;
    return [
      {
        id: row.id,
        variantId: variant.id,
        productSlug: chosen.row.slug,
        title: chosen.row.title,
        contentLocale: chosen.contentLocale,
        variantTitle: variant.title,
        options: variant.optionValues
          .toSorted((a, b) => a.optionValue.option.position - b.optionValue.option.position)
          .map(({ optionValue }) => ({
            name: pick(locale, { ar: optionValue.option.nameAr, fr: optionValue.option.nameFr, en: optionValue.option.nameEn }) ?? optionValue.option.name,
            value: pick(locale, { ar: optionValue.valueAr, fr: optionValue.valueFr, en: optionValue.valueEn }) ?? optionValue.value,
          })),
        image: image ? this.media(image, locale) : null,
        unitPrice: unavailable ? null : variant.price.toFixed(PRICE_DECIMALS),
        compareAtPrice: unavailable ? null : (variant.compareAtPrice?.toFixed(PRICE_DECIMALS) ?? null),
        quantity: unavailable ? row.quantity : quantity,
        lineTotal: (unavailable ? ZERO : variant.price.times(quantity)).toFixed(PRICE_DECIMALS),
        issue,
        campaign: null,
      },
    ];
  }

  private issueOf(buyable: boolean, reduced: boolean): CartLineIssue | null {
    if (!buyable) return 'unavailable';
    return reduced ? 'quantity_reduced' : null;
  }

  private media(row: MediaRow, locale: ContentLocaleKey): PublicMedia {
    return {
      id: row.id,
      kind: 'image',
      urls: mediaUrlsOf(this.storage, row),
      alt: pick(locale, { ar: row.altAr, fr: row.altFr, en: row.altEn }),
      width: row.width,
      height: row.height,
    };
  }
}
