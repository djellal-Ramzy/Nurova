import { createHash, timingSafeEqual } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import type { CustomerCancelReason, DeliveryMode, OrderPublicView, OrderStatus } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { PrismaService } from '../../database/prisma.service.js';
import { OrderTransitionService } from './order-transition.service.js';
import { ENDED_SHIPMENT_STATUSES } from './state-machine/shipment-liveness.js';
import { allowedActions } from './state-machine/transitions.js';

const MONEY_DECIMALS = 2;

/** Who is asking: a guest holding the order's access token, or the signed-in account that placed it. */
export type OrderOwner = { type: 'token'; token: string } | { type: 'account'; customerAccountId: string };

const PUBLIC_ORDER = {
  items: { orderBy: { id: 'asc' } },
  statusHistory: { where: { field: 'status' }, orderBy: { id: 'asc' }, select: { toValue: true, createdAt: true } },
  shippingProvider: { select: { name: true } },
  stopDesk: { select: { name: true, address: true } },
  // Basket discounts only: campaign line rows are already in the unit prices.
  discounts: { where: { target: { not: 'line' } }, orderBy: { id: 'asc' }, select: { label: true, amount: true } },
} satisfies Prisma.OrderInclude;

type PublicOrderRow = Prisma.OrderGetPayload<{ include: typeof PUBLIC_ORDER }>;

/** Unknown order, wrong token, someone else's order: one answer, so nothing can be probed. */
const notFound = (): NotFoundException => new NotFoundException({ message: 'Order not found', code: 'order_not_found' });

const hashToken = (token: string): Buffer => createHash('sha256').update(token).digest();

const tokenMatches = (token: string, storedHash: string | null): boolean => {
  if (!storedHash) return false;
  const stored = Buffer.from(storedHash, 'hex');
  const given = hashToken(token);
  return stored.length === given.length && timingSafeEqual(stored, given);
};

const ownedBy = (order: { accessTokenHash: string | null; customerAccountId: string | null }, owner: OrderOwner): boolean =>
  owner.type === 'token' ? tokenMatches(owner.token, order.accessTokenHash) : order.customerAccountId === owner.customerAccountId;

const money = (value: Prisma.Decimal): string => value.toFixed(MONEY_DECIMALS);

const isOption = (value: unknown): value is { name: string; value: string } =>
  typeof value === 'object' && value !== null && typeof (value as { name?: unknown }).name === 'string' && typeof (value as { value?: unknown }).value === 'string';

const optionsOf = (snapshot: Prisma.JsonValue): { name: string; value: string }[] => (Array.isArray(snapshot) ? snapshot.filter(isOption).map(({ name, value }) => ({ name, value })) : []);

/**
 * The customer side of an order (spec §13, §17): read it and cancel it, for a
 * guest with the order's access token or for the account that placed it.
 * Guest orders are never matched to accounts by phone.
 */
@Injectable()
export class OrderAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transitions: OrderTransitionService,
  ) {}

  async view(orderNumber: string, owner: OrderOwner): Promise<OrderPublicView> {
    const order = await this.find(orderNumber, owner);
    return this.toView(order);
  }

  /** T3 (awaiting confirmation) or T6 (confirmed, nothing at a carrier); the state machine refuses the rest with 409. */
  async cancel(orderNumber: string, owner: OrderOwner, reason: CustomerCancelReason | undefined): Promise<OrderPublicView> {
    const order = await this.find(orderNumber, owner);
    await this.transitions.apply({
      orderId: order.id,
      action: 'cancel',
      actor: { type: 'customer', customerAccountId: owner.type === 'account' ? owner.customerAccountId : order.customerAccountId },
      reasonCode: reason ?? 'customer_request',
    });
    return this.view(orderNumber, owner);
  }

  /** The order's id when the caller owns it; the same 404 as every other refusal otherwise. */
  async orderIdFor(orderNumber: string, owner: OrderOwner): Promise<string> {
    const order = await this.prisma.order.findUnique({ where: { orderNumber }, select: { id: true, accessTokenHash: true, customerAccountId: true } });
    if (!order || !ownedBy(order, owner)) throw notFound();
    return order.id;
  }

  private async find(orderNumber: string, owner: OrderOwner): Promise<PublicOrderRow> {
    const order = await this.prisma.order.findUnique({ where: { orderNumber }, include: PUBLIC_ORDER });
    if (!order || !ownedBy(order, owner)) throw notFound();
    return order;
  }

  private async canCancel(order: PublicOrderRow): Promise<boolean> {
    const status = order.status as OrderStatus;
    if (!allowedActions(status, { type: 'customer' }).includes('cancel')) return false;
    if (status === 'awaiting_confirmation') return true;
    const live = await this.prisma.shipment.count({ where: { orderId: order.id, kind: 'delivery', status: { notIn: [...ENDED_SHIPMENT_STATUSES] } } });
    return live === 0;
  }

  private async toView(order: PublicOrderRow): Promise<OrderPublicView> {
    return {
      orderNumber: order.orderNumber,
      status: order.status as OrderStatus,
      createdAt: order.createdAt.toISOString(),
      locale: order.locale,
      items: order.items.map((item) => ({
        title: item.productTitle,
        variantTitle: item.variantTitle,
        options: optionsOf(item.optionsSnapshot),
        imageUrl: item.imageUrl,
        quantity: item.quantity,
        unitPrice: money(item.unitPrice),
        lineTotal: money(item.lineTotal),
      })),
      currency: 'DZD',
      subtotal: money(order.subtotal),
      discountTotal: money(order.discountTotal),
      discounts: order.discounts.map((discount) => ({ label: discount.label, amount: money(discount.amount) })),
      shippingFee: money(order.shippingFee),
      total: money(order.total),
      codAmount: money(order.codAmount),
      paymentMethod: order.paymentMethod,
      delivery: {
        mode: order.deliveryMode as DeliveryMode,
        providerName: order.shippingProvider?.name ?? null,
        stopDesk: order.stopDesk ? { name: order.stopDesk.name, address: order.stopDesk.address } : null,
        fullName: order.shippingFullName,
        phone: order.shippingPhoneE164,
        phoneAlt: order.shippingPhoneAlt,
        wilayaName: order.wilayaName,
        communeName: order.communeName,
        addressLine: order.addressLine,
      },
      note: order.customerNote,
      timeline: order.statusHistory.map((entry) => ({ status: entry.toValue as OrderStatus, at: entry.createdAt.toISOString() })),
      canCancel: await this.canCancel(order),
    };
  }
}
