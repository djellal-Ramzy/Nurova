import { Injectable, NotFoundException } from '@nestjs/common';
import {
  ORDER_EXPORT_MAX_ROWS,
  type AdminOrderDetail,
  type AdminOrderListItem,
  type AdminOrderListPage,
  type AdminOrderTimelineEntry,
  type ConfirmationStatus,
  type DeliveryMode,
  type OrderListFilters,
  type OrderListQuery,
  type OrderListSort,
  type OrderListTab,
  type OrderStatus,
  type PaymentStatus,
  type PermissionKey,
  type RiskLevel,
  type RiskReason,
  type ShipmentStatus,
  type ReturnKind,
  type ReturnStatus,
} from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { normalizeAlgerianPhone } from '@nuvora/validation';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ENDED_SHIPMENT_STATUSES } from './state-machine/shipment-liveness.js';
import { allowedActions } from './state-machine/transitions.js';

const MONEY_DECIMALS = 2;
const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;
/** Shorter digit runs match too many phones to mean anything. */
const MIN_PHONE_DIGITS = 4;
// The country code or trunk 0 before a partial number. Matches "213" in "2135551", "0" in "05551"; leaves "5551" whole.
// https://regex101.com/?flavor=javascript&regex=%5E(213%7C0)&testString=2135551%0A05551%0A5551
const NATIONAL_PREFIX = /^(213|0)/;
export const EDITABLE_STATUSES: readonly OrderStatus[] = ['awaiting_confirmation', 'confirmed', 'preparing'];

// Characters that are not digits. Matches " ", "-", "+"; leaves "0555123456" untouched.
// https://regex101.com/?flavor=javascript&flags=g&regex=%5CD&testString=%2B213%20555-12-34-56
const NON_DIGITS = /\D/g;
// A CSV cell a spreadsheet would run as a formula. Matches "=SUM(A1)", "+1", "-2", "@x"; rejects "Amina", "0555".
// https://regex101.com/?flavor=javascript&regex=%5E%5B%3D%2B%5C-%40%5Ct%5Cr%5D&testString=%3DSUM(A1)%0A%2B1%0AAmina
const FORMULA_START = /^[=+\-@\t\r]/;
// Characters that make a CSV cell need quoting. Matches "a,b", 'say "hi"', "two\nlines"; rejects "plain".
// https://regex101.com/?flavor=javascript&regex=%5B%22%2C%5Cn%5Cr%5D&testString=a%2Cb%0Aplain
const NEEDS_QUOTES = /[",\n\r]/;

const AWAITING: Prisma.OrderWhereInput = { status: 'awaiting_confirmation' };

/** Each tab is a fixed condition on top of the filters. */
const TAB_WHERE: Readonly<Record<OrderListTab, Prisma.OrderWhereInput>> = {
  all: {},
  to_confirm: { ...AWAITING, confirmationStatus: { in: ['awaiting', 'in_progress'] } },
  callbacks: { ...AWAITING, confirmationStatus: 'callback' },
  held: { ...AWAITING, confirmationStatus: 'manual_review' },
  confirmed: { status: 'confirmed' },
  preparing: { status: 'preparing' },
  ready_to_ship: { status: 'ready_to_ship' },
  in_transit: { status: { in: ['shipped', 'out_for_delivery', 'failed_delivery'] } },
  delivered: { status: 'delivered' },
  returns: { status: { in: ['returning', 'returned'] } },
  cancelled: { status: 'cancelled' },
};

const ORDER_BY: Readonly<Record<OrderListSort, Prisma.OrderOrderByWithRelationInput[]>> = {
  newest: [{ createdAt: 'desc' }, { id: 'desc' }],
  oldest: [{ createdAt: 'asc' }, { id: 'asc' }],
  total_desc: [{ total: 'desc' }, { createdAt: 'desc' }],
};

const LIST_SELECT = {
  id: true,
  orderNumber: true,
  createdAt: true,
  status: true,
  confirmationStatus: true,
  paymentStatus: true,
  shippingFullName: true,
  shippingPhoneE164: true,
  wilayaName: true,
  communeName: true,
  addressLine: true,
  deliveryMode: true,
  total: true,
  codAmount: true,
  riskLevel: true,
  holdReason: true,
  callbackAt: true,
  shippingProvider: { select: { name: true } },
  _count: { select: { items: true } },
} satisfies Prisma.OrderSelect;

type ListRow = Prisma.OrderGetPayload<{ select: typeof LIST_SELECT }>;

const DETAIL_INCLUDE = {
  customer: { select: { id: true, email: true, riskProfile: { select: { totalOrders: true, deliveredOrders: true, refusedOrders: true } } } },
  items: { orderBy: { id: 'asc' } },
  shippingProvider: { select: { name: true } },
  stopDesk: { select: { name: true } },
  statusHistory: { orderBy: { id: 'asc' }, include: { actor: { select: { fullName: true } } } },
  verifications: { orderBy: { createdAt: 'asc' }, include: { agent: { select: { fullName: true } } } },
  notes: { orderBy: { createdAt: 'asc' }, include: { author: { select: { fullName: true } } } },
  riskAssessments: { orderBy: { createdAt: 'desc' }, take: 1 },
  shipments: { orderBy: { createdAt: 'asc' }, include: { provider: { select: { name: true } }, events: { orderBy: { occurredAt: 'asc' } } } },
  returns: { orderBy: { createdAt: 'asc' }, select: { id: true, kind: true, status: true, createdAt: true, items: { select: { orderItemId: true, quantity: true } } } },
} satisfies Prisma.OrderInclude;

type DetailRow = Prisma.OrderGetPayload<{ include: typeof DETAIL_INCLUDE }>;

const money = (value: Prisma.Decimal): string => value.toFixed(MONEY_DECIMALS);
const notFound = (): NotFoundException => new NotFoundException({ message: 'Order not found', code: 'order_not_found' });

/** Order number, phone in any format ("0555 12 34 56", "+213555123456", "555123456"), or name. */
const searchWhere = (raw: string | undefined): Prisma.OrderWhereInput => {
  const q = raw?.trim();
  if (!q) return {};
  const conditions: Prisma.OrderWhereInput[] = [{ orderNumber: { contains: q, mode: 'insensitive' } }, { shippingFullName: { contains: q, mode: 'insensitive' } }];
  const phone = normalizeAlgerianPhone(q);
  if (phone) conditions.push({ shippingPhoneE164: phone }, { shippingPhoneAlt: phone });
  // A partial number: digits without the leading 0 or country code, matched anywhere.
  const digits = q.replace(NON_DIGITS, '').replace(NATIONAL_PREFIX, '');
  if (!phone && digits.length >= MIN_PHONE_DIGITS) conditions.push({ shippingPhoneE164: { contains: digits } }, { shippingPhoneAlt: { contains: digits } });
  return { OR: conditions };
};

const dayStart = (iso: string): Date => new Date(iso);
/** A bare date as the upper bound means the whole day. */
const dayEnd = (iso: string): Date => (iso.length <= 'YYYY-MM-DD'.length ? new Date(`${iso}T23:59:59.999Z`) : new Date(iso));

export const whereOf = (filters: OrderListFilters): Prisma.OrderWhereInput => ({
  AND: [
    TAB_WHERE[filters.tab ?? 'all'],
    filters.status ? { status: filters.status } : {},
    filters.confirmationStatus ? { confirmationStatus: filters.confirmationStatus } : {},
    filters.riskLevel ? { riskLevel: filters.riskLevel } : {},
    filters.wilayaId ? { wilayaId: filters.wilayaId } : {},
    filters.providerId ? { shippingProviderId: filters.providerId } : {},
    filters.deliveryMode ? { deliveryMode: filters.deliveryMode } : {},
    filters.from || filters.to ? { createdAt: { ...(filters.from ? { gte: dayStart(filters.from) } : {}), ...(filters.to ? { lte: dayEnd(filters.to) } : {}) } } : {},
    searchWhere(filters.q),
  ],
});

const toListItem = (row: ListRow): AdminOrderListItem => ({
  id: row.id,
  orderNumber: row.orderNumber,
  createdAt: row.createdAt.toISOString(),
  status: row.status as OrderStatus,
  confirmationStatus: row.confirmationStatus as ConfirmationStatus,
  paymentStatus: row.paymentStatus as PaymentStatus,
  customerName: row.shippingFullName,
  phone: row.shippingPhoneE164,
  wilayaName: row.wilayaName,
  communeName: row.communeName,
  deliveryMode: row.deliveryMode as DeliveryMode,
  providerName: row.shippingProvider?.name ?? null,
  itemCount: row._count.items,
  total: money(row.total),
  riskLevel: row.riskLevel as RiskLevel | null,
  held: row.confirmationStatus === 'manual_review' || row.holdReason !== null,
  callbackAt: row.callbackAt?.toISOString() ?? null,
});

const csvCell = (value: string | number | null): string => {
  const text = value === null ? '' : String(value);
  const safe = FORMULA_START.test(text) ? `'${text}` : text;
  return NEEDS_QUOTES.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

const CSV_COLUMNS = ['order_number', 'created_at', 'status', 'confirmation_status', 'payment_status', 'customer_name', 'phone', 'wilaya', 'commune', 'address', 'delivery_mode', 'provider', 'items', 'total', 'cod_amount', 'risk_level'] as const;

const csvRow = (row: ListRow): string =>
  [
    row.orderNumber,
    row.createdAt.toISOString(),
    row.status,
    row.confirmationStatus,
    row.paymentStatus,
    row.shippingFullName,
    row.shippingPhoneE164,
    row.wilayaName,
    row.communeName,
    row.addressLine,
    row.deliveryMode,
    row.shippingProvider?.name ?? null,
    row._count.items,
    money(row.total),
    money(row.codAmount),
    row.riskLevel,
  ]
    .map(csvCell)
    .join(',');

export type Staff = { id: string; permissions: ReadonlySet<PermissionKey>; ipAddress?: string | null };

/**
 * Back-office reading of orders (spec §16): the list (tabs, combined
 * filters, search by number, phone in any format or name), the detail with
 * one timeline merging status changes, calls, notes and carrier events, and
 * the audited CSV export. Writes go through OrderTransitionService and
 * OrderEditService.
 */
@Injectable()
export class OrdersAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: OrderListQuery): Promise<AdminOrderListPage> {
    const pageSize = Math.min(Math.max(query.pageSize ?? DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE);
    const page = Math.max(query.page ?? 1, 1);
    const where = whereOf(query);
    const [rows, total] = await Promise.all([
      this.prisma.order.findMany({ where, select: LIST_SELECT, orderBy: ORDER_BY[query.sort ?? 'newest'], skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.order.count({ where }),
    ]);
    return { items: rows.map(toListItem), total, page, pageSize };
  }

  async detail(orderId: string, staff: Staff): Promise<AdminOrderDetail> {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, include: DETAIL_INCLUDE });
    if (!order) throw notFound();
    return this.toDetail(order, staff);
  }

  /** CSV of the filtered orders (newest first, at most ORDER_EXPORT_MAX_ROWS). Audited with the filters and the count, never the rows. */
  async export(filters: OrderListFilters, staff: Staff): Promise<{ csv: string; rows: number; truncated: boolean }> {
    const where = whereOf(filters);
    const rows = await this.prisma.order.findMany({ where, select: LIST_SELECT, orderBy: ORDER_BY.newest, take: ORDER_EXPORT_MAX_ROWS + 1 });
    const truncated = rows.length > ORDER_EXPORT_MAX_ROWS;
    const kept = rows.slice(0, ORDER_EXPORT_MAX_ROWS);
    await this.audit.record({
      actorId: staff.id,
      ipAddress: staff.ipAddress ?? null,
      action: 'order.exported',
      entityType: 'order',
      entityId: 'export',
      after: { filters, rows: kept.length, truncated },
    });
    // A byte-order mark so spreadsheets read Arabic names as UTF-8.
    const csv = `﻿${[CSV_COLUMNS.join(','), ...kept.map(csvRow)].join('\r\n')}\r\n`;
    return { csv, rows: kept.length, truncated };
  }

  /** A parcel coming back without its return yet, or delivered units not yet claimed. */
  private returnable(order: DetailRow, status: OrderStatus, claimed: ReadonlyMap<string, number>): boolean {
    if (status === 'returning') return !order.returns.some((row) => row.kind === 'refusal' || row.kind === 'failed_delivery');
    return status === 'delivered' && order.items.some((item) => item.fulfilledQty > (claimed.get(item.id) ?? 0));
  }

  private toDetail(order: DetailRow, staff: Staff): AdminOrderDetail {
    const status = order.status as OrderStatus;
    const liveShipment = order.shipments.some((shipment) => shipment.kind === 'delivery' && !(ENDED_SHIPMENT_STATUSES as readonly string[]).includes(shipment.status));
    const [assessment] = order.riskAssessments;
    const claimed = order.returns.flatMap((row) => row.items).reduce((sums, item) => sums.set(item.orderItemId, (sums.get(item.orderItemId) ?? 0) + item.quantity), new Map<string, number>());
    const profile = order.customer.riskProfile;
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      version: order.version,
      createdAt: order.createdAt.toISOString(),
      source: order.source,
      locale: order.locale,
      status,
      confirmationStatus: order.confirmationStatus as ConfirmationStatus,
      paymentStatus: order.paymentStatus as PaymentStatus,
      confirmationMethod: order.confirmationMethod,
      holdReason: order.holdReason,
      callbackAt: order.callbackAt?.toISOString() ?? null,
      phoneVerifiedAt: order.phoneVerifiedAt?.toISOString() ?? null,
      customer: {
        id: order.customer.id,
        fullName: order.shippingFullName,
        phone: order.shippingPhoneE164,
        phoneAlt: order.shippingPhoneAlt,
        email: order.customer.email,
        totalOrders: profile?.totalOrders ?? 0,
        deliveredOrders: profile?.deliveredOrders ?? 0,
        refusedOrders: profile?.refusedOrders ?? 0,
      },
      delivery: {
        mode: order.deliveryMode as DeliveryMode,
        wilayaId: order.wilayaId,
        wilayaName: order.wilayaName,
        communeId: order.communeId,
        communeName: order.communeName,
        addressLine: order.addressLine,
        stopDeskName: order.stopDesk?.name ?? null,
        providerName: order.shippingProvider?.name ?? null,
      },
      items: order.items.map((item) => ({
        id: item.id,
        variantId: item.variantId,
        productTitle: item.productTitle,
        variantTitle: item.variantTitle,
        sku: item.sku,
        quantity: item.quantity,
        unitPrice: money(item.unitPrice),
        lineTotal: money(item.lineTotal),
        weightGrams: item.weightGrams,
        weightIsDefault: item.weightIsDefault,
        returnableQty: Math.max(0, item.fulfilledQty - (claimed.get(item.id) ?? 0)),
      })),
      usesDefaultWeight: order.items.some((item) => item.weightIsDefault),
      totals: { subtotal: money(order.subtotal), discountTotal: money(order.discountTotal), shippingFee: money(order.shippingFee), total: money(order.total), codAmount: money(order.codAmount) },
      customerNote: order.customerNote,
      cancelReason: order.cancelReason,
      risk: {
        level: (assessment?.level ?? order.riskLevel) as RiskLevel | null,
        score: assessment?.score ?? order.riskScore,
        reasons: (assessment?.triggeredRules ?? []) as unknown as RiskReason[],
        assessedAt: assessment?.createdAt.toISOString() ?? null,
      },
      shipments: order.shipments.map((shipment) => ({
        id: shipment.id,
        status: shipment.status as ShipmentStatus,
        providerName: shipment.carrierName ?? shipment.provider.name,
        trackingNumber: shipment.trackingNumber,
        trackingUrl: shipment.trackingUrl,
        createdAt: shipment.createdAt.toISOString(),
      })),
      timeline: this.timelineOf(order),
      // Returned only through a return (received, inspected, approved): stock comes back at approval.
      allowedActions: allowedActions(status, { type: 'staff', permissions: staff.permissions }).filter((action) => action !== 'mark_returned'),
      returnable: staff.permissions.has('orders.write') && this.returnable(order, status, claimed),
      returns: order.returns.map((row) => ({ id: row.id, kind: row.kind as ReturnKind, status: row.status as ReturnStatus, createdAt: row.createdAt.toISOString() })),
      editable: EDITABLE_STATUSES.includes(status) && !liveShipment && staff.permissions.has('orders.write'),
    };
  }

  /** Every event of the order, oldest first. */
  private timelineOf(order: DetailRow): AdminOrderTimelineEntry[] {
    const entries: AdminOrderTimelineEntry[] = [
      ...order.statusHistory.map(
        (row): AdminOrderTimelineEntry => ({
          kind: 'status',
          at: row.createdAt.toISOString(),
          field: row.field as Extract<AdminOrderTimelineEntry, { kind: 'status' }>['field'],
          from: row.fromValue,
          to: row.toValue,
          source: row.source,
          actorName: row.actor?.fullName ?? null,
          reasonCode: row.reasonCode,
          comment: row.comment,
        }),
      ),
      ...order.verifications.map(
        (call): AdminOrderTimelineEntry => ({
          kind: 'call',
          at: call.createdAt.toISOString(),
          attemptNo: call.attemptNo,
          outcome: call.outcome,
          agentName: call.agent?.fullName ?? null,
          durationSec: call.durationSec,
          callbackAt: call.callbackAt?.toISOString() ?? null,
          note: call.note,
        }),
      ),
      ...order.notes.map((note): AdminOrderTimelineEntry => ({ kind: 'note', at: note.createdAt.toISOString(), body: note.body, authorName: note.author?.fullName ?? null })),
      ...order.shipments.flatMap((shipment) =>
        shipment.events.map(
          (event): AdminOrderTimelineEntry => ({
            kind: 'shipment',
            at: event.occurredAt.toISOString(),
            status: event.status,
            description: event.description,
            location: event.location,
            trackingNumber: shipment.trackingNumber,
          }),
        ),
      ),
    ];
    return entries.toSorted((a, b) => a.at.localeCompare(b.at));
  }
}
