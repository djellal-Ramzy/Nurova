import { ConflictException, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { normalizeIp } from '@nestjs/throttler';
import type { CheckoutDelivery, CheckoutDiscount, CheckoutQuote, PlacedOrderResponse } from '@nuvora/contracts';
import { normalizeAlgerianPhone } from '@nuvora/validation';
import { PrismaService } from '../../database/prisma.service.js';
import { CartService, type CartOwner } from '../cart/cart.service.js';
import { OrderCreationService, type CheckoutSource, type CreationContext } from '../orders/order-creation.service.js';
import { PrivacyHasher } from '../../common/security/privacy-hasher.js';
import { PricingService, type AppliedBasketDiscount } from '../pricing/pricing.service.js';
import type { ShippingQuote } from '../shipping/options/delivery-options.service.js';
import type { CheckoutQuoteDto, CheckoutSourceDto, PlaceOrderDto } from './checkout.dto.js';
import { sanitizeAttribution } from '../attribution/attribution-sanitizer.js';
import { invalidRequest, QuoteTokens } from './quote-tokens.js';

/** Hard ceiling per phone, whatever the risk score says (bursts above it are scored, not refused). */
const PHONE_ORDERS_PER_HOUR = 5;
const MS_PER_HOUR = 3_600_000;

const discountOf = (applied: AppliedBasketDiscount): CheckoutDiscount => ({
  label: applied.label,
  amount: applied.amount,
  code: applied.code,
  source: applied.code ? 'code' : 'automatic',
  conditional: applied.conditional,
});

const deliveryOf = (quote: ShippingQuote): CheckoutDelivery => ({
  providerName: quote.providerName,
  connectionId: quote.connectionId,
  deliveryMode: quote.deliveryMode,
  fee: quote.fee,
  freeShipping: quote.freeShipping,
  stopDeskId: quote.stopDeskId,
});

/**
 * Storefront checkout on top of the shared services: the quote uses the
 * same lines and pricing as order creation; placing an order adds the
 * anti-abuse checks (honeypot, quote age, per-phone ceiling) in front of
 * OrderCreationService. Idempotency is handled by the route.
 */
@Injectable()
export class CheckoutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly carts: CartService,
    private readonly orders: OrderCreationService,
    private readonly pricing: PricingService,
    private readonly tokens: QuoteTokens,
    private readonly hasher: PrivacyHasher,
  ) {}

  /** The summary before the phone is known: phone-based discount rules show as conditional (spec §6.4). */
  async quote(input: CheckoutQuoteDto, owner: CartOwner, ipAddress: string | null): Promise<CheckoutQuote> {
    const lines = await this.orders.linesFor(await this.sourceOf(input.source, owner), input.locale);
    const quote = await this.pricing.quote(lines, input.shipping, input.destination, { couponCode: input.couponCode, ipHash: this.guessKeyOf(ipAddress), locale: input.locale });
    return {
      lines: quote.lines.map((line) => ({ variantId: line.variantId, quantity: line.quantity, basePrice: line.basePrice, unitPrice: line.unitPrice, lineTotal: line.lineTotal, tier: line.tier, campaign: line.campaign ? { label: line.campaign.label, endsAt: line.campaign.endsAt, showCountdown: line.campaign.showCountdown, slug: line.campaign.slug } : null })),
      subtotal: quote.subtotal,
      discountTotal: quote.discountTotal,
      shippingFee: quote.shippingFee,
      total: quote.total,
      currency: 'DZD',
      delivery: deliveryOf(quote.shipping),
      discount: quote.discount ? discountOf(quote.discount) : null,
      coupon: quote.coupon,
      quoteToken: this.tokens.issue(),
    };
  }

  async place(input: PlaceOrderDto, owner: CartOwner, context: CreationContext): Promise<PlacedOrderResponse> {
    // Bots fill every field; people never see this one. Same answer as any invalid request.
    if (input.website?.trim()) throw invalidRequest();
    this.tokens.verify(input.quoteToken);
    await this.checkPhoneCeiling(input.customer.phone);
    const placed = await this.orders.create(
      {
        source: await this.sourceOf(input.source, owner),
        locale: input.locale,
        customer: input.customer,
        destination: input.destination,
        shipping: input.shipping,
        note: input.note,
        couponCode: input.couponCode,
        expectedTotal: input.expectedTotal,
        // Untrusted browser data: known keys only, capped; ad-pixel ids only with ads consent.
        attribution: sanitizeAttribution(input.attribution, input.consent?.ads === true),
        consent: input.consent ? { ads: input.consent.ads, marketing: input.consent.marketing === true } : null,
      },
      { ...context, guessKey: this.guessKeyOf(context.ipAddress ?? null) },
    );
    return {
      orderNumber: placed.orderNumber,
      accessToken: placed.accessToken,
      duplicate: placed.duplicate,
      status: placed.status,
      total: placed.total,
      codAmount: placed.codAmount,
      delivery: placed.shipping ? deliveryOf(placed.shipping) : null,
      nextStep: placed.nextStep,
    };
  }

  /** Who counts as one guesser of codes: the keyed IP hash, or the normalised IP when no key is set (kept in the rate-limit store only). */
  private guessKeyOf(ipAddress: string | null): string | undefined {
    if (!ipAddress) return undefined;
    return this.hasher.ipHash(ipAddress) ?? `ip:${normalizeIp(ipAddress)}`;
  }

  private async sourceOf(source: CheckoutSourceDto, owner: CartOwner): Promise<CheckoutSource> {
    if (source.type === 'items') return { type: 'items', items: source.items ?? [] };
    const cartId = await this.carts.find(owner);
    if (!cartId) throw new ConflictException({ message: 'Your cart is empty', code: 'empty_cart' });
    return { type: 'cart', cartId };
  }

  private async checkPhoneCeiling(phone: string): Promise<void> {
    const phoneE164 = normalizeAlgerianPhone(phone);
    // An invalid number is refused by order creation with a field error.
    if (!phoneE164) return;
    const recent = await this.prisma.order.count({ where: { shippingPhoneE164: phoneE164, createdAt: { gte: new Date(Date.now() - MS_PER_HOUR) } } });
    if (recent >= PHONE_ORDERS_PER_HOUR) {
      throw new HttpException({ message: 'Too many orders from this phone number: try again later', code: 'too_many_orders' }, HttpStatus.TOO_MANY_REQUESTS);
    }
  }
}
