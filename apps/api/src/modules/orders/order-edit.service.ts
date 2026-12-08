import { BadRequestException, ConflictException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { MAX_CART_LINE_QUANTITY, type ContentLocaleKey, type DeliveryMode, type EditOrderRequest, type OrderStatus } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { normalizeAlgerianPhone } from '@nuvora/validation';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { isSellable } from '../cart/cart-view.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { PricingService, type LineRequest, type OrderQuote } from '../pricing/pricing.service.js';
import { RiskService } from '../risk/risk.service.js';
import { SettingsService } from '../settings/settings.service.js';
import type { ShippingChoice } from '../shipping/options/delivery-options.service.js';
import { OrderCreationService } from './order-creation.service.js';
import { EDITABLE_STATUSES, type Staff } from './orders-admin.service.js';
import { ENDED_SHIPMENT_STATUSES } from './state-machine/shipment-liveness.js';

type Tx = Prisma.TransactionClient;

const MONEY_DECIMALS = 2;
const TRANSACTION_TIMEOUT_MS = 15_000;
const NAME_MIN_LENGTH = 2;
const NAME_MAX_LENGTH = 120;
const ADDRESS_MAX_LENGTH = 255;
const MAX_LINES = 20;

const invalid = (field: string, message: string): BadRequestException => new BadRequestException({ message, code: 'invalid_order', fields: { [field]: message } });
const stale = (): ConflictException => new ConflictException({ message: 'The order changed since you opened it; reload it', code: 'stale_order' });
const isCode = (error: unknown, code: string): boolean => error instanceof HttpException && (error.getResponse() as { code?: string }).code === code;
const money = (value: Prisma.Decimal.Value): string => new Prisma.Decimal(value).toFixed(MONEY_DECIMALS);

type CurrentOrder = Prisma.OrderGetPayload<{ include: { items: true } }>;

/** The order after the edit, everything computed server-side. */
type Plan = {
  contact: { fullName: string; phoneE164: string; phoneAlt: string | null };
  destination: { wilayaId: number; communeId: number | null; addressLine: string | null; wilayaName: string; communeName: string | null };
  lines: LineRequest[];
  quote: OrderQuote;
  /** Unit price per variant on the edited order. */
  unitPrices: Map<string, string>;
  shippingFee: string;
  shippingChanged: boolean;
  contactChanged: boolean;
};

const linesOf = (order: CurrentOrder): LineRequest[] => order.items.flatMap((item) => (item.variantId ? [{ variantId: item.variantId, quantity: item.quantity }] : []));

/** One line per variant. */
const mergeLines = (items: readonly LineRequest[]): LineRequest[] => [
  ...items.reduce((byVariant, item) => byVariant.set(item.variantId, (byVariant.get(item.variantId) ?? 0) + item.quantity), new Map<string, number>()).entries(),
].map(([variantId, quantity]) => ({ variantId, quantity }));

/**
 * Staff edits of an order (spec §6, "Edits"): customer, destination,
 * delivery and lines, while the order is awaiting confirmation, confirmed or
 * preparing and nothing is at a carrier. Version-checked under the row lock
 * (409 stale_order, nothing changed). Reservations follow the new lines
 * (each changed variant is released and held again at its new quantity, in
 * variant-id order; 409 out_of_stock when stock is short). Unit prices stay
 * as ordered unless `reprice`; the delivery fee is quoted again only when
 * the destination or delivery changes (or on reprice). Risk is assessed
 * again when the phone, name or address changes: a new hold is applied to an
 * order awaiting confirmation, an existing one is never cleared.
 */
@Injectable()
export class OrderEditService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly creation: OrderCreationService,
    private readonly inventory: InventoryService,
    private readonly risk: RiskService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  async edit(orderId: string, request: EditOrderRequest, staff: Staff): Promise<void> {
    const current = await this.prisma.order.findUnique({ where: { id: orderId }, include: { items: { orderBy: { id: 'asc' } } } });
    if (!current) throw new NotFoundException({ message: 'Order not found', code: 'order_not_found' });
    if (current.version !== request.expectedVersion) throw stale();
    this.checkEditable(current.status as OrderStatus);
    // Pricing and delivery are read before the transaction (no provider call happens in it).
    const plan = await this.planOf(current, request);
    const assessment = plan.contactChanged ? await this.assessRisk(current, plan) : null;

    await this.prisma.$transaction(
      async (tx) => {
        const [locked] = await tx.$queryRaw<{ version: number; status: string }[]>`SELECT version, status FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
        if (!locked || locked.version !== request.expectedVersion) throw stale();
        this.checkEditable(locked.status as OrderStatus);
        await this.checkNoLiveShipment(tx, orderId);
        await this.applyLines(tx, current, plan);
        await this.adjustReservations(tx, orderId, linesOf(current), plan.lines);
        const totals = this.totalsOf(plan);
        const hold = assessment?.hold && current.status === 'awaiting_confirmation' && current.confirmationStatus !== 'manual_review' ? assessment.hold : null;
        await tx.order.update({
          where: { id: orderId },
          data: {
            shippingFullName: plan.contact.fullName,
            shippingPhoneE164: plan.contact.phoneE164,
            shippingPhoneAlt: plan.contact.phoneAlt,
            wilayaId: plan.destination.wilayaId,
            communeId: plan.destination.communeId,
            wilayaName: plan.destination.wilayaName,
            communeName: plan.destination.communeName,
            addressLine: plan.destination.addressLine,
            ...(plan.shippingChanged
              ? {
                  deliveryMode: plan.quote.shipping.deliveryMode,
                  stopDeskId: plan.quote.shipping.stopDeskId,
                  shippingProviderId: plan.quote.shipping.providerId,
                  shippingAccountId: plan.quote.shipping.connectionId,
                  shippingQuote: plan.quote.shipping as unknown as Prisma.InputJsonValue,
                }
              : {}),
            ...totals,
            codAmount: totals.total,
            ...(hold ? { confirmationStatus: 'manual_review', holdReason: hold } : {}),
            version: { increment: 1 },
          },
        });
        await tx.payment.updateMany({ where: { orderId, method: 'cod', status: 'pending' }, data: { amount: totals.total } });
        if (assessment) await this.risk.record(orderId, assessment, tx);
        if (hold) {
          await tx.orderStatusHistory.create({
            data: { orderId, field: 'confirmation_status', fromValue: current.confirmationStatus, toValue: 'manual_review', source: 'staff', actorId: staff.id, reasonCode: hold, metadata: { rule: 'edit_reassessed' } },
          });
        }
        await this.audit.record(
          {
            actorId: staff.id,
            ipAddress: staff.ipAddress ?? null,
            action: 'order.edited',
            entityType: 'order',
            entityId: orderId,
            before: { version: current.version, total: money(current.total), shippingFee: money(current.shippingFee), lines: linesOf(current) },
            after: { version: current.version + 1, total: totals.total, shippingFee: totals.shippingFee, lines: plan.lines, changed: this.changedParts(request), reprice: request.reprice === true },
          },
          tx,
        );
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
  }

  private checkEditable(status: OrderStatus): void {
    if (!EDITABLE_STATUSES.includes(status)) throw new ConflictException({ message: 'This order can no longer be edited', code: 'order_not_editable' });
  }

  private async checkNoLiveShipment(tx: Tx, orderId: string): Promise<void> {
    const live = await tx.shipment.count({ where: { orderId, kind: 'delivery', status: { notIn: [...ENDED_SHIPMENT_STATUSES] } } });
    if (live > 0) throw new ConflictException({ message: 'Cancel the shipment with the carrier first', code: 'live_shipment' });
  }

  private async planOf(order: CurrentOrder, request: EditOrderRequest): Promise<Plan> {
    const contact = this.contactOf(order, request.customer);
    const destinationInput = request.destination ?? { wilayaId: order.wilayaId, communeId: order.communeId ?? 0, addressLine: order.addressLine };
    const addressLine = destinationInput.addressLine?.trim() || null;
    if (addressLine && addressLine.length > ADDRESS_MAX_LENGTH) throw invalid('addressLine', 'This address is too long');
    const geography = request.destination ? await this.creation.geographyOf(destinationInput) : { wilayaName: order.wilayaName, communeName: order.communeName };
    const lines = request.items ? await this.newLines(order, request.items) : linesOf(order);
    const choice: ShippingChoice = request.shipping ?? {
      deliveryMode: order.deliveryMode as DeliveryMode,
      ...(order.shippingAccountId ? { connectionId: order.shippingAccountId } : {}),
      ...(order.stopDeskId ? { stopDeskId: order.stopDeskId } : {}),
    };
    const quote = await this.pricing.quote(lines, choice, { wilayaId: destinationInput.wilayaId, communeId: destinationInput.communeId }, { basketDiscounts: false });
    const kept = new Map(order.items.flatMap((item) => (item.variantId ? [[item.variantId, money(item.unitPrice)] as const] : [])));
    const unitPrices = new Map(quote.lines.map((line) => [line.variantId, request.reprice ? line.unitPrice : (kept.get(line.variantId) ?? line.unitPrice)]));
    const shippingChanged = Boolean(request.destination || request.shipping);
    return {
      contact,
      destination: { wilayaId: destinationInput.wilayaId, communeId: destinationInput.communeId || null, addressLine, ...geography },
      lines,
      quote,
      unitPrices,
      shippingFee: shippingChanged || request.reprice ? quote.shippingFee : money(order.shippingFee),
      shippingChanged,
      contactChanged: contact.phoneE164 !== order.shippingPhoneE164 || contact.phoneAlt !== order.shippingPhoneAlt || contact.fullName !== order.shippingFullName || addressLine !== order.addressLine,
    };
  }

  private contactOf(order: CurrentOrder, input: EditOrderRequest['customer']): Plan['contact'] {
    const fullName = (input?.fullName ?? order.shippingFullName).trim();
    if (fullName.length < NAME_MIN_LENGTH || fullName.length > NAME_MAX_LENGTH) throw invalid('fullName', 'Enter the full name');
    const phoneE164 = input?.phone === undefined ? order.shippingPhoneE164 : normalizeAlgerianPhone(input.phone);
    if (!phoneE164) throw invalid('phone', 'Enter an Algerian phone number');
    const altInput = input?.phoneAlt === undefined ? order.shippingPhoneAlt : input.phoneAlt?.trim() || null;
    const phoneAlt = altInput ? normalizeAlgerianPhone(altInput) : null;
    if (altInput && !phoneAlt) throw invalid('phoneAlt', 'Enter an Algerian phone number');
    return { fullName, phoneE164, phoneAlt: phoneAlt === phoneE164 ? null : phoneAlt };
  }

  /** Variants already on the order stay allowed (even if unpublished since); added ones must be for sale. */
  private async newLines(order: CurrentOrder, items: readonly LineRequest[]): Promise<LineRequest[]> {
    if (items.length === 0 || items.length > MAX_LINES) throw invalid('items', `Keep between 1 and ${MAX_LINES} lines`);
    if (items.some((item) => !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > MAX_CART_LINE_QUANTITY)) {
      throw invalid('items', `Quantities must be whole numbers from 1 to ${MAX_CART_LINE_QUANTITY}`);
    }
    const lines = mergeLines(items);
    const existing = new Set(linesOf(order).map((line) => line.variantId));
    const added = lines.filter((line) => !existing.has(line.variantId)).map((line) => line.variantId);
    if (added.length > 0) {
      const variants = await this.prisma.productVariant.findMany({ where: { id: { in: added } }, include: { product: true } });
      const now = new Date();
      if (variants.length !== added.length || variants.some((variant) => !isSellable(variant, now))) throw new ConflictException({ message: 'This item is not for sale', code: 'not_for_sale' });
    }
    return lines;
  }

  private async assessRisk(order: CurrentOrder, plan: Plan) {
    const privacy = await this.settings.get('privacy');
    return this.risk.assess({
      phoneE164: plan.contact.phoneE164,
      phoneAlt: plan.contact.phoneAlt,
      fullName: plan.contact.fullName,
      addressLine: plan.destination.addressLine,
      deliveryMode: plan.quote.shipping.deliveryMode,
      total: this.totalsOf(plan).total,
      ipHash: privacy.storeIpHash ? order.ipHash : null,
      excludeOrderId: order.id,
    });
  }

  private totalsOf(plan: Plan): { subtotal: string; discountTotal: string; shippingFee: string; total: string } {
    const subtotal = plan.lines.reduce((sum, line) => sum.plus(new Prisma.Decimal(plan.unitPrices.get(line.variantId) ?? '0').times(line.quantity)), new Prisma.Decimal(0));
    const discountTotal = new Prisma.Decimal(plan.quote.discountTotal);
    return { subtotal: money(subtotal), discountTotal: money(discountTotal), shippingFee: plan.shippingFee, total: money(subtotal.minus(discountTotal).plus(plan.shippingFee)) };
  }

  /** Removed lines deleted, kept lines updated, added lines snapshotted like at checkout. */
  private async applyLines(tx: Tx, order: CurrentOrder, plan: Plan): Promise<void> {
    const wanted = new Map(plan.lines.map((line) => [line.variantId, line.quantity]));
    const removed = order.items.filter((item) => !item.variantId || !wanted.has(item.variantId));
    if (removed.length > 0) await tx.orderItem.deleteMany({ where: { id: { in: removed.map((item) => item.id) } } });
    const keptItems = order.items.filter((item) => item.variantId && wanted.has(item.variantId));
    await Promise.all(
      keptItems.map(async (item) => {
        const quantity = wanted.get(item.variantId ?? '') ?? item.quantity;
        const unitPrice = plan.unitPrices.get(item.variantId ?? '') ?? money(item.unitPrice);
        await tx.orderItem.update({ where: { id: item.id }, data: { quantity, unitPrice, lineTotal: money(new Prisma.Decimal(unitPrice).times(quantity)) } });
      }),
    );
    const existing = new Set(keptItems.map((item) => item.variantId));
    const addedLines = plan.quote.lines.filter((line) => !existing.has(line.variantId));
    if (addedLines.length === 0) return;
    const priced = addedLines.map((line) => {
      const unitPrice = plan.unitPrices.get(line.variantId) ?? line.unitPrice;
      return { ...line, unitPrice, lineTotal: money(new Prisma.Decimal(unitPrice).times(line.quantity)) };
    });
    const items = await this.creation.itemsFor(priced, order.locale as ContentLocaleKey);
    await tx.order.update({ where: { id: order.id }, data: { items: { create: items } } });
  }

  /** Each variant whose quantity changed: released, then held again at its new quantity (variant-id order, as at checkout). */
  private async adjustReservations(tx: Tx, orderId: string, before: readonly LineRequest[], after: readonly LineRequest[]): Promise<void> {
    const old = new Map(before.map((line) => [line.variantId, line.quantity]));
    const next = new Map(after.map((line) => [line.variantId, line.quantity]));
    const changed = [...new Set([...old.keys(), ...next.keys()])].filter((variantId) => old.get(variantId) !== next.get(variantId)).toSorted();
    await changed.reduce<Promise<void>>(async (previous, variantId) => {
      await previous;
      await this.inventory.release(variantId, { orderId }, tx);
      const quantity = next.get(variantId) ?? 0;
      if (quantity === 0) return;
      try {
        await this.inventory.reserve(variantId, quantity, { orderId }, tx);
      } catch (error: unknown) {
        if (isCode(error, 'insufficient_stock')) throw new ConflictException({ message: 'Not enough stock for this change', code: 'out_of_stock', variantId });
        throw error;
      }
    }, Promise.resolve());
  }

  private changedParts(request: EditOrderRequest): string[] {
    return (['customer', 'destination', 'shipping', 'items'] as const).filter((part) => request[part] !== undefined);
  }
}
