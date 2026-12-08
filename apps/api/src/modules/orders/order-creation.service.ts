import { createHash, randomBytes } from 'node:crypto';
import { BadRequestException, ConflictException, HttpException, Injectable } from '@nestjs/common';
import { MAX_CART_LINE_QUANTITY, RISK_LEVELS, type CheckoutConsent, type ContentLocaleKey, type OrderActorType, type PlaceDiscountReason, type RiskLevel } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { normalizeAlgerianPhone } from '@nuvora/validation';
import { AttributionRecorder } from '../attribution/attribution-recorder.js';
import type { SanitizedAttribution } from '../attribution/attribution-sanitizer.js';
import { currentRequestContext } from '../../common/request-context/request-context.js';
import { PrivacyHasher } from '../../common/security/privacy-hasher.js';
import { PrismaService } from '../../database/prisma.service.js';
import { CartViewService, isSellable } from '../cart/cart-view.service.js';
import { pick, pickRow } from '../catalog-public/localize.js';
import { DiscountLookupService } from '../discounts/discount-lookup.service.js';
import { consumeUse } from '../discounts/discount-usage.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { MediaStorage } from '../media/media-storage.js';
import { mediaUrlsOf } from '../media/media-urls.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { MONEY_DECIMALS } from '../pricing/pricing.js';
import { PricingService, type LineRequest, type OrderQuote, type QuoteOptions } from '../pricing/pricing.service.js';
import { RiskService } from '../risk/risk.service.js';
import type { RiskResult } from '../risk/risk-engine.js';
import { SettingsService } from '../settings/settings.service.js';
import type { ShippingChoice, ShippingQuote } from '../shipping/options/delivery-options.service.js';

type Tx = Prisma.TransactionClient;

export type CheckoutSource = { type: 'cart'; cartId: string } | { type: 'items'; items: readonly LineRequest[] };

/** What the customer (or staff) asked for. Prices never come from here, only the expected total to compare. */
export type OrderDraft = {
  source: CheckoutSource;
  locale: ContentLocaleKey;
  customer: { fullName: string; phone: string; phoneAlt?: string | null; email?: string | null };
  destination: { wilayaId: number; communeId: number; addressLine?: string | null };
  shipping: ShippingChoice;
  note?: string | null;
  /** The discount code as typed; the order is re-priced with it and the phone. */
  couponCode?: string;
  /** The total the customer saw; a different server total answers 409 price_changed with the new quote. */
  expectedTotal?: string;
  /** Already sanitised by the API layer (task G1). */
  attribution?: SanitizedAttribution | null;
  consent?: CheckoutConsent | null;
};

/** Who places the order and from where (set by the API layer, never by the body). */
export type CreationContext = {
  actor: { type: Extract<OrderActorType, 'customer'>; customerAccountId: string | null } | { type: Extract<OrderActorType, 'staff'>; userId: string };
  ipAddress?: string | null;
  /** Who counts as one code guesser (checkout's key); a blocked one has its code ignored here too. */
  guessKey?: string;
  userAgent?: string | null;
};

export type NextStep = 'await_call' | 'verify_phone';

export type PlacedOrder = {
  orderId: string;
  orderNumber: string;
  /** Returned once, to the creator only; null when an earlier identical order is returned instead. */
  accessToken: string | null;
  /** True when the same phone placed the same items moments ago: that order is returned, nothing new is created. */
  duplicate: boolean;
  status: string;
  total: string;
  codAmount: string;
  shipping: ShippingQuote | null;
  nextStep: NextStep;
};

/** Spec §9: the same phone and the same items within this window return the first order. */
const DUPLICATE_WINDOW_MS = 600_000;
const USER_AGENT_MAX = 256;
const NAME_MIN_LENGTH = 2;
const NAME_MAX_LENGTH = 120;
const ADDRESS_MAX_LENGTH = 255;
const NOTE_MAX_LENGTH = 500;
const MAX_BUY_NOW_LINES = 10;
const ACCESS_TOKEN_BYTES = 32;
const TRANSACTION_TIMEOUT_MS = 15_000;

const SNAPSHOT_INCLUDE = {
  image: true,
  optionValues: { include: { optionValue: { include: { option: true } } } },
  product: {
    include: {
      translations: { select: { locale: true, title: true, slug: true } },
      media: { where: { kind: 'image' }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }], take: 1 },
    },
  },
} satisfies Prisma.ProductVariantInclude;

type SnapshotVariant = Prisma.ProductVariantGetPayload<{ include: typeof SNAPSHOT_INCLUDE }>;

/** Thrown inside the order transaction when the discount was lost there (last use taken, phone rule); answered as price_changed after a fresh quote. */
class DiscountLost extends Error {
  constructor(readonly reason: PlaceDiscountReason) {
    super(reason);
  }
}

const hasPhoneRule = (rule: { firstOrderOnly: boolean; usageLimitPerCustomer: number | null }): boolean => rule.firstOrderOnly || rule.usageLimitPerCustomer !== null;

/** Why the discount the customer saw is not on the new quote, when a discount rule explains it. */
const reasonOf = (quote: OrderQuote): PlaceDiscountReason | null => quote.phoneBlock ?? (quote.coupon && quote.coupon.status !== 'applied' ? quote.coupon.status : null);

const invalid = (field: string, message: string): BadRequestException => new BadRequestException({ message, code: 'invalid_order', fields: { [field]: message } });
const isCode = (error: unknown, code: string): boolean => error instanceof HttpException && (error.getResponse() as { code?: string }).code === code;
const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');
const signatureOf = (lines: readonly LineRequest[]): string =>
  lines
    .map((line) => `${line.variantId}:${line.quantity}`)
    .toSorted()
    .join(',');
const atLeast = (level: RiskLevel, threshold: RiskLevel): boolean => RISK_LEVELS.indexOf(level) >= RISK_LEVELS.indexOf(threshold);

/** One line per variant: repeated Buy Now items add up. */
const mergeLines = (items: readonly LineRequest[]): LineRequest[] => [
  ...items.reduce((byVariant, item) => byVariant.set(item.variantId, (byVariant.get(item.variantId) ?? 0) + item.quantity), new Map<string, number>()).entries(),
].map(([variantId, quantity]) => ({ variantId, quantity }));

/**
 * The only place orders are created (spec §9 step 4). Everything the order
 * keeps is computed here from server data: lines, prices, delivery, risk.
 * One transaction writes the customer, the order with its snapshots, the
 * stock reservations (variant-id order, so two orders never deadlock), the
 * COD payment, the T1 history, the risk assessment, the cart conversion and
 * the outbox messages. Provider calls never happen here.
 */
@Injectable()
export class OrderCreationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly carts: CartViewService,
    private readonly pricing: PricingService,
    private readonly risk: RiskService,
    private readonly inventory: InventoryService,
    private readonly outbox: OutboxService,
    private readonly settings: SettingsService,
    private readonly hasher: PrivacyHasher,
    private readonly storage: MediaStorage,
    private readonly attribution: AttributionRecorder,
    private readonly discounts: DiscountLookupService,
  ) {}

  async create(draft: OrderDraft, context: CreationContext): Promise<PlacedOrder> {
    const customer = this.checkCustomer(draft);
    const lines = await this.linesFor(draft.source, draft.locale);
    const duplicate = await this.findDuplicate(customer.phoneE164, lines);
    if (duplicate) return duplicate;

    const quoteOptions: QuoteOptions = { couponCode: draft.couponCode, ipHash: context.guessKey, countMisses: false, locale: draft.locale };
    // First without the phone, exactly as the customer was quoted: a total that does not match is answered from this
    // quote, so a wrong total never tells whether that phone has ordered before.
    const shown = await this.pricing.quote(lines, draft.shipping, draft.destination, quoteOptions);
    // A discount lost between quote and order must end in the 409, never in an order at another price (spec §6.4).
    if (draft.expectedTotal === undefined && (draft.couponCode?.trim() || shown.discount)) throw invalid('expectedTotal', 'The total shown to the customer is required with a discount');
    if (draft.expectedTotal !== undefined && !new Prisma.Decimal(draft.expectedTotal).equals(shown.total)) throw this.priceChanged(shown, reasonOf(shown));
    const quote = await this.pricing.quote(lines, draft.shipping, draft.destination, { ...quoteOptions, phoneE164: customer.phoneE164 });
    if (draft.expectedTotal !== undefined && !new Prisma.Decimal(draft.expectedTotal).equals(quote.total)) throw this.priceChanged(quote, reasonOf(quote));
    const [variants, geography, settings] = await Promise.all([this.snapshotsOf(lines), this.geographyOf(draft.destination), this.creationSettings()]);
    const ipHash = settings.storeIpHash ? this.hasher.ipHash(context.ipAddress) : null;
    const assessment = await this.risk.assess({
      phoneE164: customer.phoneE164,
      phoneAlt: customer.phoneAlt,
      fullName: customer.fullName,
      addressLine: customer.addressLine,
      deliveryMode: quote.shipping.deliveryMode,
      total: quote.total,
      ipHash,
    });
    const verifyPhone = settings.phoneVerificationMode === 'required_for_risk' && atLeast(assessment.level, settings.riskThreshold);
    const accessToken = randomBytes(ACCESS_TOKEN_BYTES).toString('base64url');

    const order = await this.prisma.$transaction(
      async (tx) => {
        const customerId = await this.upsertCustomer(tx, customer, draft.locale);
        await this.recheckPhone(tx, quote, customer.phoneE164);
        const [{ number }] = await tx.$queryRaw<[{ number: string }]>`SELECT next_order_number() AS number`;
        const created = await tx.order.create({
          data: {
            orderNumber: number,
            customerId,
            customerAccountId: context.actor.type === 'customer' ? context.actor.customerAccountId : null,
            source: this.sourceOf(draft, context),
            channel: context.actor.type === 'staff' ? 'manual' : 'storefront',
            cartId: draft.source.type === 'cart' ? draft.source.cartId : null,
            accessTokenHash: hashToken(accessToken),
            confirmationStatus: assessment.hold ? 'manual_review' : 'awaiting',
            holdReason: assessment.hold,
            shippingFullName: customer.fullName,
            shippingPhoneE164: customer.phoneE164,
            shippingPhoneAlt: customer.phoneAlt,
            wilayaId: draft.destination.wilayaId,
            communeId: draft.destination.communeId,
            wilayaName: geography.wilayaName,
            communeName: geography.communeName,
            addressLine: customer.addressLine,
            deliveryMode: quote.shipping.deliveryMode,
            stopDeskId: quote.shipping.stopDeskId,
            customerNote: customer.note,
            shippingProviderId: quote.shipping.providerId,
            shippingAccountId: quote.shipping.connectionId,
            shippingQuote: quote.shipping as unknown as Prisma.InputJsonValue,
            subtotal: quote.subtotal,
            discountTotal: quote.discountTotal,
            shippingFee: quote.shippingFee,
            total: quote.total,
            codAmount: quote.total,
            paymentMethod: 'cod',
            locale: draft.locale,
            ipHash,
            userAgent: context.userAgent?.slice(0, USER_AGENT_MAX) ?? null,
            items: { create: quote.lines.map((line) => this.itemOf(line, variants.get(line.variantId), draft.locale)) },
            payments: { create: { method: 'cod', provider: 'carrier', amount: quote.total } },
          },
          select: { id: true, orderNumber: true, status: true },
        });
        await this.recordDiscounts(tx, created.id, customerId, quote);
        await this.reserve(tx, created.id, lines);
        await this.recordHistory(tx, created.id, context, assessment);
        await this.risk.record(created.id, assessment, tx);
        await this.attribution.record(tx, { orderId: created.id, customerId, ipHash }, draft.attribution ?? null, draft.consent ?? null);
        if (draft.source.type === 'cart') await tx.cart.update({ where: { id: draft.source.cartId }, data: { status: 'converted', convertedOrderId: created.id } });
        await this.enqueueFollowUps(tx, created, verifyPhone, settings.autoConfirm);
        return created;
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    ).catch(async (error: unknown) => {
      if (!(error instanceof DiscountLost)) throw error;
      throw this.priceChanged(await this.pricing.quote(lines, draft.shipping, draft.destination, quoteOptions), error.reason);
    });

    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      accessToken,
      duplicate: false,
      status: order.status,
      total: quote.total,
      codAmount: quote.total,
      shipping: quote.shipping,
      nextStep: verifyPhone ? 'verify_phone' : 'await_call',
    };
  }

  private checkCustomer(draft: OrderDraft) {
    const fullName = draft.customer.fullName.trim();
    if (fullName.length < NAME_MIN_LENGTH || fullName.length > NAME_MAX_LENGTH) throw invalid('fullName', 'Enter your full name');
    const phoneE164 = normalizeAlgerianPhone(draft.customer.phone);
    if (!phoneE164) throw invalid('phone', 'Enter an Algerian phone number');
    const alt = draft.customer.phoneAlt?.trim() ? normalizeAlgerianPhone(draft.customer.phoneAlt) : null;
    if (draft.customer.phoneAlt?.trim() && !alt) throw invalid('phoneAlt', 'Enter an Algerian phone number');
    const addressLine = draft.destination.addressLine?.trim() || null;
    if (addressLine && addressLine.length > ADDRESS_MAX_LENGTH) throw invalid('addressLine', 'This address is too long');
    const note = draft.note?.trim() || null;
    if (note && note.length > NOTE_MAX_LENGTH) throw invalid('note', 'This note is too long');
    return { fullName, phoneE164, phoneAlt: alt === phoneE164 ? null : alt, email: draft.customer.email?.trim() || null, addressLine, note };
  }

  /** Shared with the checkout quote. Cart: the active cart exactly as shown, refused when any line changed. Buy Now: the given items; the cart is not touched. */
  async linesFor(source: CheckoutSource, locale: ContentLocaleKey): Promise<LineRequest[]> {
    if (source.type === 'cart') {
      const cart = await this.prisma.cart.findFirst({ where: { id: source.cartId, status: 'active' }, select: { id: true } });
      const view = cart ? await this.carts.view(cart.id, locale) : null;
      if (!view || view.lines.length === 0) throw new ConflictException({ message: 'Your cart is empty', code: 'empty_cart' });
      if (view.hasIssues) throw new ConflictException({ message: 'Some items in your cart changed: check it again', code: 'cart_changed', cart: view });
      return view.lines.map((line) => ({ variantId: line.variantId, quantity: line.quantity }));
    }
    const { items } = source;
    if (items.length === 0 || items.length > MAX_BUY_NOW_LINES) throw invalid('items', 'Choose between 1 and 10 products');
    if (items.some((item) => !Number.isInteger(item.quantity) || item.quantity < 1)) throw invalid('items', 'Quantities must be whole numbers from 1');
    const lines = mergeLines(items);
    if (lines.some((line) => line.quantity > MAX_CART_LINE_QUANTITY)) throw invalid('items', 'At most 20 of one product per order');
    const variants = await this.prisma.productVariant.findMany({ where: { id: { in: lines.map((line) => line.variantId) } }, include: { product: true } });
    const now = new Date();
    const sellable = new Set(variants.filter((variant) => isSellable(variant, now)).map((variant) => variant.id));
    if (lines.some((line) => !sellable.has(line.variantId))) throw new ConflictException({ message: 'This item is not for sale', code: 'not_for_sale' });
    return lines;
  }

  /** A double submit or a quick retry of the same order: return the first one, create nothing. */
  private async findDuplicate(phoneE164: string, lines: readonly LineRequest[]): Promise<PlacedOrder | null> {
    const recent = await this.prisma.order.findMany({
      where: { shippingPhoneE164: phoneE164, createdAt: { gte: new Date(Date.now() - DUPLICATE_WINDOW_MS) }, status: { not: 'cancelled' } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, orderNumber: true, status: true, total: true, codAmount: true, confirmationStatus: true, shippingQuote: true, items: { select: { variantId: true, quantity: true } } },
    });
    const signature = signatureOf(lines);
    const same = recent.find((order) => signatureOf(order.items.map((item) => ({ variantId: item.variantId ?? '', quantity: item.quantity }))) === signature);
    if (!same) return null;
    return {
      orderId: same.id,
      orderNumber: same.orderNumber,
      accessToken: null,
      duplicate: true,
      status: same.status,
      total: same.total.toFixed(MONEY_DECIMALS),
      codAmount: same.codAmount.toFixed(MONEY_DECIMALS),
      shipping: same.shippingQuote as unknown as ShippingQuote | null,
      nextStep: 'await_call',
    };
  }

  private async snapshotsOf(lines: readonly LineRequest[]): Promise<Map<string, SnapshotVariant>> {
    const rows = await this.prisma.productVariant.findMany({ where: { id: { in: lines.map((line) => line.variantId) } }, include: SNAPSHOT_INCLUDE });
    return new Map(rows.map((row) => [row.id, row]));
  }

  /** Order line snapshots (titles in the order's language, options, weights, cost) for priced lines; staff edits add lines with it. */
  async itemsFor(lines: OrderQuote['lines'], locale: ContentLocaleKey): Promise<Prisma.OrderItemCreateWithoutOrderInput[]> {
    const variants = await this.snapshotsOf(lines);
    return lines.map((line) => this.itemOf(line, variants.get(line.variantId), locale));
  }

  /** Shared with staff edits: the commune must belong to the wilaya; labels are the French names. */
  async geographyOf(destination: OrderDraft['destination']) {
    const commune = await this.prisma.commune.findUnique({ where: { id: destination.communeId }, include: { wilaya: true } });
    if (!commune || commune.wilayaId !== destination.wilayaId) throw new BadRequestException({ message: 'Choose a commune of the selected wilaya', code: 'invalid_destination' });
    // French names are what carriers and staff read on labels; the Arabic one is shown to customers from the geography tables.
    return { wilayaName: commune.wilaya.nameFr, communeName: commune.nameFr };
  }

  private async creationSettings() {
    const [privacy, verification, auto] = await Promise.all([this.settings.get('privacy'), this.settings.get('phone_verification'), this.settings.get('auto_confirmation')]);
    return { storeIpHash: privacy.storeIpHash, phoneVerificationMode: verification.mode, riskThreshold: verification.riskThreshold as RiskLevel, autoConfirm: auto.enabled };
  }

  private sourceOf(draft: OrderDraft, context: CreationContext): string {
    if (context.actor.type === 'staff') return 'staff';
    return draft.source.type === 'cart' ? 'cart' : 'buy_now';
  }

  private itemOf(line: OrderQuote['lines'][number], variant: SnapshotVariant | undefined, locale: ContentLocaleKey): Prisma.OrderItemCreateWithoutOrderInput {
    if (!variant) throw new ConflictException({ message: 'This item is not for sale', code: 'not_for_sale' });
    const image = variant.image ?? variant.product.media[0] ?? null;
    return {
      product: { connect: { id: variant.productId } },
      variant: { connect: { id: variant.id } },
      productTitle: pickRow(locale, variant.product.translations)?.row.title ?? variant.title,
      variantTitle: variant.title,
      sku: variant.sku,
      imageUrl: image ? mediaUrlsOf(this.storage, image).thumbnail : null,
      optionsSnapshot: variant.optionValues
        .toSorted((a, b) => a.optionValue.option.position - b.optionValue.option.position)
        .map(({ optionValue }) => ({
          name: pick(locale, { ar: optionValue.option.nameAr, fr: optionValue.option.nameFr, en: optionValue.option.nameEn }) ?? optionValue.option.name,
          value: pick(locale, { ar: optionValue.valueAr, fr: optionValue.valueFr, en: optionValue.valueEn }) ?? optionValue.value,
        })),
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      listPrice: line.basePrice,
      unitCost: variant.costPrice,
      lineTotal: line.lineTotal,
      discountAmount: line.campaign?.saving ?? '0.00',
      weightGrams: line.unitWeightGrams,
      weightIsDefault: line.weightIsDefault,
    };
  }

  /** Customers are keyed by phone; the first order's name stays, the dates move. */
  private async upsertCustomer(tx: Tx, customer: ReturnType<OrderCreationService['checkCustomer']>, locale: ContentLocaleKey): Promise<string> {
    const now = new Date();
    const row = await tx.customer.upsert({
      where: { phoneE164: customer.phoneE164 },
      create: { phoneE164: customer.phoneE164, fullName: customer.fullName, email: customer.email, locale, firstOrderAt: now, lastOrderAt: now },
      update: { lastOrderAt: now },
      select: { id: true, firstOrderAt: true },
    });
    if (!row.firstOrderAt) await tx.customer.update({ where: { id: row.id }, data: { firstOrderAt: now } });
    await tx.customerRiskProfile.upsert({ where: { customerId: row.id }, create: { customerId: row.id, totalOrders: 1 }, update: { totalOrders: { increment: 1 } } });
    return row.id;
  }

  /** Variant-id order: two orders sharing variants lock them in the same order. No counts leak to the buyer. */
  private async reserve(tx: Tx, orderId: string, lines: readonly LineRequest[]): Promise<void> {
    const sorted = lines.toSorted((a, b) => a.variantId.localeCompare(b.variantId));
    await sorted.reduce<Promise<void>>(
      (previous, line) =>
        previous.then(async () => {
          try {
            await this.inventory.reserve(line.variantId, line.quantity, { orderId }, tx);
          } catch (error: unknown) {
            if (isCode(error, 'insufficient_stock')) throw new ConflictException({ message: 'An item just sold out', code: 'out_of_stock', variantId: line.variantId });
            throw error;
          }
        }),
      Promise.resolve(),
    );
  }

  /** T1: creation, plus the review hold when risk asks for one. */
  private async recordHistory(tx: Tx, orderId: string, context: CreationContext, assessment: RiskResult): Promise<void> {
    const common = {
      orderId,
      source: context.actor.type,
      actorId: context.actor.type === 'staff' ? context.actor.userId : null,
      customerAccountId: context.actor.type === 'customer' ? context.actor.customerAccountId : null,
      requestId: currentRequestContext()?.requestId ?? null,
    };
    await tx.orderStatusHistory.createMany({
      data: [
        { ...common, field: 'status', fromValue: null, toValue: 'awaiting_confirmation', metadata: { rule: 'T1', riskLevel: assessment.level, riskScore: assessment.score } },
        { ...common, field: 'payment_status', fromValue: null, toValue: 'unpaid' },
        ...(assessment.hold ? [{ ...common, field: 'confirmation_status', fromValue: null, toValue: 'manual_review', reasonCode: assessment.hold }] : []),
      ],
    });
  }

  /** Handled after commit by the outbox worker (notifications C4, phone verification C6, auto-confirmation C7). */
  private async enqueueFollowUps(tx: Tx, order: { id: string; orderNumber: string }, verifyPhone: boolean, autoConfirm: boolean): Promise<void> {
    const message = (topic: string) => ({ topic, aggregateType: 'order', aggregateId: order.id, payload: { orderId: order.id, orderNumber: order.orderNumber, ...(topic === 'notification.send' ? { event: 'order.placed', occurrence: 'once' } : {}) }, dedupKey: `order:${order.id}:${topic}` });
    const topics = ['notification.send', ...(verifyPhone ? ['phone_verification.start'] : []), ...(autoConfirm ? ['auto_confirmation.evaluate'] : [])];
    await topics.reduce<Promise<unknown>>((previous, topic) => previous.then(() => this.outbox.enqueue(tx, message(topic))), Promise.resolve());
  }

  private priceChanged(quote: OrderQuote, reason: PlaceDiscountReason | null): ConflictException {
    return new ConflictException({ message: 'Prices or delivery changed: check the new total', code: 'price_changed', reason, quote: this.publicQuote(quote) });
  }

  /** Phone rules again, now that the customer row is locked: a parallel order from the same phone has committed or waits. */
  private async recheckPhone(tx: Tx, quote: OrderQuote, phoneE164: string): Promise<void> {
    const rule = quote.discount?.rule;
    if (!rule || !hasPhoneRule(rule)) return;
    const block = await this.discounts.phoneBlock(rule, phoneE164, tx);
    if (block) throw new DiscountLost(block);
  }

  /**
   * The basket discount with its rule snapshot, its redemption and one use of
   * its counters (spec §6.5); one line row per campaign-priced item, for
   * reporting only (not in discountTotal, spec §6.8).
   */
  private async recordDiscounts(tx: Tx, orderId: string, customerId: string, quote: OrderQuote): Promise<void> {
    const applied = quote.discount;
    if (applied) {
      if (!(await consumeUse(tx, applied.rule.id, applied.couponId))) throw new DiscountLost('used_up');
      const { rule } = applied;
      await tx.orderDiscount.create({
        data: { orderId, discountId: rule.id, couponCode: applied.code, label: applied.label, valueType: rule.valueType, amount: applied.amount, value: rule.value, maxDiscountAmount: rule.maxDiscountAmount, minSubtotal: rule.minSubtotal, target: applied.target },
      });
      await tx.couponRedemption.create({ data: { couponId: applied.couponId, discountId: rule.id, customerId, orderId, status: 'applied' } });
    }
    const onSale = quote.lines.filter((line) => line.campaign !== null);
    if (onSale.length === 0) return;
    const items = await tx.orderItem.findMany({ where: { orderId }, select: { id: true, variantId: true } });
    const itemOf = new Map(items.map((item) => [item.variantId, item.id]));
    await tx.orderDiscount.createMany({
      data: onSale.flatMap((line) =>
        line.campaign ? [{ orderId, discountId: line.campaign.discountId, label: line.campaign.label, valueType: line.campaign.valueType, amount: line.campaign.saving, value: line.campaign.value, target: 'line', orderItemId: itemOf.get(line.variantId) ?? null }] : [],
      ),
    });
  }

  /** What a customer may see of a quote (no carrier cost, no rate ids). */
  private publicQuote(quote: OrderQuote) {
    return {
      lines: quote.lines.map((line) => ({ variantId: line.variantId, quantity: line.quantity, unitPrice: line.unitPrice, lineTotal: line.lineTotal })),
      subtotal: quote.subtotal,
      discountTotal: quote.discountTotal,
      shippingFee: quote.shippingFee,
      total: quote.total,
    };
  }
}
