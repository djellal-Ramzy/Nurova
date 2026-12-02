import { HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import type { DeliveryMode, OrderStatus, OrderTrackingView, ShipmentStatus } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { normalizeAlgerianPhone } from '@nuvora/validation';
import { PrivacyHasher } from '../../common/security/privacy-hasher.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { NOT_REGISTERED_SHIPMENT_STATUSES } from './state-machine/shipment-liveness.js';

/** Spec §13: wrong phones per order number, and failed lookups per IP, within an hour. */
export const MAX_FAILURES_PER_ORDER = 5;
export const MAX_FAILURES_PER_IP = 20;
const WINDOW_MINUTES = 60;
const MS_PER_MINUTE = 60_000;
const WINDOW_MS = WINDOW_MINUTES * MS_PER_MINUTE;
const MONEY_DECIMALS = 2;
const VISIBLE_PHONE_DIGITS = 2;
const ALGERIA_PREFIX = '+213';

const TRACKED_ORDER = {
  items: { orderBy: { id: 'asc' }, select: { productTitle: true, variantTitle: true, quantity: true, lineTotal: true } },
  statusHistory: { where: { field: 'status' }, orderBy: { id: 'asc' }, select: { toValue: true, createdAt: true } },
  shipments: {
    where: { kind: 'delivery', status: { notIn: [...NOT_REGISTERED_SHIPMENT_STATUSES] } },
    orderBy: { createdAt: 'desc' },
    take: 1,
    include: { provider: { select: { name: true } }, events: { orderBy: { occurredAt: 'asc' }, select: { status: true, occurredAt: true, location: true } } },
  },
} satisfies Prisma.OrderInclude;

type TrackedOrder = Prisma.OrderGetPayload<{ include: typeof TRACKED_ORDER }>;

/** Unknown order and wrong phone get exactly this answer. */
const notFound = (): NotFoundException => new NotFoundException({ message: 'No order matches this number and phone', code: 'order_not_found' });
const tooMany = (): HttpException =>
  new HttpException({ message: 'Too many attempts: try again in an hour', code: 'too_many_lookups' }, HttpStatus.TOO_MANY_REQUESTS);

/** "+213555123456" → "+213 ••••••• 56". */
export const maskPhone = (phoneE164: string): string => {
  const national = phoneE164.startsWith(ALGERIA_PREFIX) ? phoneE164.slice(ALGERIA_PREFIX.length) : phoneE164;
  const hidden = '•'.repeat(Math.max(national.length - VISIBLE_PHONE_DIGITS, 0));
  return `${ALGERIA_PREFIX} ${hidden} ${national.slice(-VISIBLE_PHONE_DIGITS)}`;
};

const money = (value: Prisma.Decimal): string => value.toFixed(MONEY_DECIMALS);

/**
 * Tracking by order number + phone (spec §13). Each lookup is recorded in
 * order_lookup_attempts (hashed order number and IP, purged after 7 days);
 * 5 wrong phones for one order number, or 20 failures from one IP, within an
 * hour lock further lookups (429) and the lock is audited once.
 */
@Injectable()
export class OrderTrackingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hasher: PrivacyHasher,
    private readonly audit: AuditService,
  ) {}

  async track(orderNumber: string, phone: string, ipAddress: string | null): Promise<OrderTrackingView> {
    const orderNumberHash = this.hasher.orderNumberHash(orderNumber);
    const ipHash = this.hasher.ipHash(ipAddress);
    await this.assertNotLocked(orderNumberHash, ipHash);

    const order = await this.prisma.order.findUnique({ where: { orderNumber }, include: TRACKED_ORDER });
    const phoneE164 = normalizeAlgerianPhone(phone);
    const matches = Boolean(order && phoneE164 && (order.shippingPhoneE164 === phoneE164 || order.shippingPhoneAlt === phoneE164));
    await this.prisma.orderLookupAttempt.create({ data: { orderNumberHash, ipHash, success: matches } });
    if (!order || !matches) {
      await this.auditIfJustLocked(orderNumberHash, ipHash, ipAddress);
      throw notFound();
    }
    return this.toView(order);
  }

  private since(): Date {
    return new Date(Date.now() - WINDOW_MS);
  }

  private async failures(where: Prisma.OrderLookupAttemptWhereInput): Promise<number> {
    return this.prisma.orderLookupAttempt.count({ where: { ...where, success: false, createdAt: { gte: this.since() } } });
  }

  private async assertNotLocked(orderNumberHash: string, ipHash: string | null): Promise<void> {
    const [byOrder, byIp] = await Promise.all([this.failures({ orderNumberHash }), ipHash ? this.failures({ ipHash }) : Promise.resolve(0)]);
    if (byOrder >= MAX_FAILURES_PER_ORDER || byIp >= MAX_FAILURES_PER_IP) throw tooMany();
  }

  /** The failure that reaches a limit is audited; later refusals are not (they never reach the lookup). */
  private async auditIfJustLocked(orderNumberHash: string, ipHash: string | null, ipAddress: string | null): Promise<void> {
    const [byOrder, byIp] = await Promise.all([this.failures({ orderNumberHash }), ipHash ? this.failures({ ipHash }) : Promise.resolve(0)]);
    const lockedBy = [byOrder === MAX_FAILURES_PER_ORDER ? 'order_number' : null, byIp === MAX_FAILURES_PER_IP ? 'ip' : null].filter((value): value is string => value !== null);
    if (lockedBy.length === 0) return;
    await this.audit.recordSafely({
      actorId: null,
      actorType: 'customer',
      ipAddress,
      action: 'order.lookup_locked',
      entityType: 'order',
      entityId: orderNumberHash,
      after: { lockedBy, failuresForOrderNumber: byOrder, failuresForIp: byIp, windowMinutes: WINDOW_MINUTES },
    });
  }

  private toView(order: TrackedOrder): OrderTrackingView {
    const [shipment] = order.shipments;
    return {
      orderNumber: order.orderNumber,
      status: order.status as OrderStatus,
      createdAt: order.createdAt.toISOString(),
      wilayaName: order.wilayaName,
      maskedPhone: maskPhone(order.shippingPhoneE164),
      deliveryMode: order.deliveryMode as DeliveryMode,
      items: order.items.map((item) => ({ title: item.productTitle, variantTitle: item.variantTitle, quantity: item.quantity, lineTotal: money(item.lineTotal) })),
      currency: 'DZD',
      shippingFee: money(order.shippingFee),
      total: money(order.total),
      codAmount: money(order.codAmount),
      timeline: order.statusHistory.map((entry) => ({ status: entry.toValue as OrderStatus, at: entry.createdAt.toISOString() })),
      shipment: shipment
        ? {
            carrierName: shipment.carrierName ?? shipment.provider.name,
            trackingNumber: shipment.trackingNumber,
            trackingUrl: shipment.trackingUrl,
            status: shipment.status as ShipmentStatus,
            events: shipment.events.map((event) => ({ status: event.status as ShipmentStatus, at: event.occurredAt.toISOString(), location: event.location })),
          }
        : null,
    };
  }
}
