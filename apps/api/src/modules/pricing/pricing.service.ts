import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@nuvora/database';
import { PrismaService } from '../../database/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { DeliveryOptionsService, type Destination, type ShippingChoice, type ShippingQuote } from '../shipping/options/delivery-options.service.js';
import { MONEY_DECIMALS, priceItems, type PricedLines, type PricingItem } from './pricing.js';

export type LineRequest = { variantId: string; quantity: number };

/** A priced order before it exists: lines, shipping snapshot and totals. Client prices are never used. */
export type OrderQuote = PricedLines & { shipping: ShippingQuote; shippingFee: string; total: string };

/** Only what pricing reads: the price, the weights and the product's tiers. */
export const PRICING_VARIANT_SELECT = {
  id: true,
  price: true,
  weightGrams: true,
  product: { select: { id: true, weightGrams: true, quantityTiers: { select: { minQty: true, unitPrice: true, label: true, isActive: true } } } },
} satisfies Prisma.ProductVariantSelect;

/**
 * The one place prices are computed, for the cart and for checkout alike
 * (spec §2.5). Availability and sellability are the caller's checks.
 */
@Injectable()
export class PricingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly delivery: DeliveryOptionsService,
  ) {}

  /** Prices rows the caller has already loaded (the cart view). */
  async price(items: readonly PricingItem[]): Promise<PricedLines> {
    const { defaultParcelWeightGrams } = await this.settings.get('shipping');
    return priceItems(items, defaultParcelWeightGrams);
  }

  /** Prices lines by variant id, in the order given. */
  async priceLines(lines: readonly LineRequest[]): Promise<PricedLines> {
    const variants = await this.prisma.productVariant.findMany({ where: { id: { in: lines.map((line) => line.variantId) }, deletedAt: null }, select: PRICING_VARIANT_SELECT });
    const byId = new Map(variants.map((variant) => [variant.id, variant]));
    const items = lines.map((line) => {
      const variant = byId.get(line.variantId);
      if (!variant) throw new BadRequestException({ message: 'One of the products is not available any more', code: 'unknown_variant' });
      return { quantity: line.quantity, variant };
    });
    return this.price(items);
  }

  /** Lines plus delivery for a destination: what checkout shows and what the order snapshots. */
  async quote(lines: readonly LineRequest[], choice: ShippingChoice, destination: Destination): Promise<OrderQuote> {
    if (lines.length === 0) throw new BadRequestException({ message: 'There is nothing to order', code: 'empty_order' });
    const priced = await this.priceLines(lines);
    const shipping = await this.delivery.quote(choice, destination, { weightGrams: priced.totalWeightGrams, weightSource: priced.weightSource, subtotal: priced.subtotal });
    const total = new Prisma.Decimal(priced.subtotal).minus(priced.discountTotal).plus(shipping.fee);
    return { ...priced, shipping, shippingFee: shipping.fee, total: total.toFixed(MONEY_DECIMALS) };
  }
}
