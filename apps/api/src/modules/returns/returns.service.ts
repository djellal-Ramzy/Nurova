import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  OPEN_RETURN_STATUSES,
  type CreateReturnRequest,
  type InspectReturnRequest,
  type PermissionKey,
  type ReturnCondition,
  type ReturnDisposition,
  type ReturnKind,
  type ReturnListQuery,
  type ReturnsPage,
  type ReturnStatus,
  type ReturnView,
} from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { InventoryService, type StockLocationCode } from '../inventory/inventory.service.js';
import { OrderTransitionService } from '../orders/order-transition.service.js';

type Tx = Prisma.TransactionClient;

const TRANSACTION_TIMEOUT_MS = 15_000;
const PAGE_SIZE = 50;
const NOTE_MAX_LENGTH = 1000;

/** Staff acting on returns (from the request). */
export type ReturnStaff = { id: string; permissions: ReadonlySet<PermissionKey>; ipAddress?: string | null };

const DISPOSITION_FOR: Readonly<Record<ReturnCondition, ReturnDisposition>> = { sellable: 'restock', damaged: 'damaged_stock', missing: 'write_off' };
/** Where approved goods go; missing ones move nothing. */
const LOCATION_FOR: Readonly<Record<ReturnDisposition, StockLocationCode | null>> = { restock: 'MAIN', damaged_stock: 'DAMAGED', write_off: null };
const RECEIVABLE: ReadonlySet<string> = new Set(['announced', 'in_transit']);
const INSPECTABLE: ReadonlySet<string> = new Set(['received', 'inspected']);
/** A parcel coming back for these reasons was refused by the customer; anything else is a failed delivery. */
const REFUSAL_REASON = 'refused';

const RETURN_INCLUDE = {
  order: { select: { orderNumber: true, status: true } },
  approvedBy: { select: { fullName: true } },
  items: { include: { orderItem: { select: { sku: true, productTitle: true, variantTitle: true } } }, orderBy: { id: 'asc' } },
} satisfies Prisma.ReturnInclude;
type ReturnRow = Prisma.ReturnGetPayload<{ include: typeof RETURN_INCLUDE }>;

const LIST_INCLUDE = { order: { select: { orderNumber: true, status: true } }, approvedBy: { select: { fullName: true } }, _count: { select: { items: true } } } satisfies Prisma.ReturnInclude;

const conflict = (code: string, message: string): ConflictException => new ConflictException({ message, code });
const invalid = (code: string, message: string, fields?: Record<string, string>): BadRequestException => new BadRequestException({ message, code, ...(fields ? { fields } : {}) });
const notFound = (): NotFoundException => new NotFoundException({ message: 'Return not found', code: 'return_not_found' });
const iso = (value: Date | null): string | null => value?.toISOString() ?? null;

/**
 * Returns (spec §11). A parcel coming back (order "returning") brings every
 * shipped line; a delivered customer sends back chosen lines. Reception
 * (orders.write) moves the order: T14 for a parcel, T15 once every
 * delivered unit is back (a partial return leaves it delivered). Inspection
 * gives each line a condition. Approval (inventory.adjust) is the only step
 * that touches stock, once: sellable → MAIN, damaged → DAMAGED, missing →
 * nothing (written off).
 */
@Injectable()
export class ReturnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly transitions: OrderTransitionService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ReturnListQuery): Promise<ReturnsPage> {
    const page = Math.max(1, query.page ?? 1);
    const statusFilter = query.status === 'open' ? { in: [...OPEN_RETURN_STATUSES] } : query.status;
    const where: Prisma.ReturnWhereInput = { ...(statusFilter ? { status: statusFilter } : {}), ...(query.orderId ? { orderId: query.orderId } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.return.findMany({ where, include: LIST_INCLUDE, orderBy: { createdAt: 'desc' }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
      this.prisma.return.count({ where }),
    ]);
    return {
      items: rows.map((row) => ({
        id: row.id,
        orderId: row.orderId,
        orderNumber: row.order.orderNumber,
        orderStatus: row.order.status,
        kind: row.kind as ReturnKind,
        status: row.status as ReturnStatus,
        reason: row.reason,
        createdAt: row.createdAt.toISOString(),
        receivedAt: iso(row.receivedAt),
        inspectedAt: iso(row.inspectedAt),
        approvedAt: iso(row.approvedAt),
        approvedByName: row.approvedBy?.fullName ?? null,
        itemCount: row._count.items,
      })),
      total,
      page,
      pageSize: PAGE_SIZE,
    };
  }

  async view(id: string): Promise<ReturnView> {
    const row = await this.prisma.return.findUnique({ where: { id }, include: RETURN_INCLUDE });
    if (!row) throw notFound();
    return this.toView(row);
  }

  async create(orderId: string, input: CreateReturnRequest, staff: ReturnStaff): Promise<ReturnView> {
    const id = await this.prisma.$transaction(
      async (tx) => {
        const [locked] = await tx.$queryRaw<{ status: string }[]>`SELECT status FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
        if (!locked) throw new NotFoundException({ message: 'Order not found', code: 'order_not_found' });
        if (locked.status === 'returning') return this.createParcelReturn(tx, orderId, input, staff);
        if (locked.status === 'delivered') return this.createCustomerReturn(tx, orderId, input, staff);
        throw conflict('order_not_returnable', 'Only a parcel coming back or a delivered order can have a return');
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
    return this.view(id);
  }

  /** The goods are back at the store: quantities counted as returned; the order follows (T14, or T15 when everything is back). */
  async receive(id: string, staff: ReturnStaff): Promise<ReturnView> {
    await this.prisma.$transaction(
      async (tx) => {
        const row = await this.lockReturn(tx, id);
        if (!RECEIVABLE.has(row.status)) throw conflict('already_received', 'This return was already received');
        const now = new Date();
        await tx.return.update({ where: { id }, data: { status: 'received', receivedAt: now, processedById: staff.id } });
        const items = await tx.returnItem.findMany({ where: { returnId: id }, select: { orderItemId: true, quantity: true } });
        await items.reduce(async (previous, item) => {
          await previous;
          await tx.orderItem.update({ where: { id: item.orderItemId }, data: { returnedQty: { increment: item.quantity } } });
        }, Promise.resolve());
        if (await this.orderFullyBack(tx, row.order_id)) {
          await this.transitions.apply({ orderId: row.order_id, action: 'mark_returned', actor: this.actorOf(staff), metadata: { returnId: id } }, tx);
        }
        await this.audit.record({ actorId: staff.id, ipAddress: staff.ipAddress ?? null, action: 'return.received', entityType: 'return', entityId: id, after: { orderId: row.order_id } }, tx);
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
    return this.view(id);
  }

  /** A condition for every line; may be corrected until approval. */
  async inspect(id: string, input: InspectReturnRequest, staff: ReturnStaff): Promise<ReturnView> {
    await this.prisma.$transaction(
      async (tx) => {
        const row = await this.lockReturn(tx, id);
        if (!INSPECTABLE.has(row.status)) throw conflict(RECEIVABLE.has(row.status) ? 'not_received' : 'already_approved', RECEIVABLE.has(row.status) ? 'Receive the return before inspecting it' : 'This return is already approved');
        const lines = await tx.returnItem.findMany({ where: { returnId: id }, select: { id: true } });
        const given = new Map(input.items.map((item) => [item.id, item.condition]));
        if (given.size !== input.items.length || lines.length !== given.size || lines.some((line) => !given.has(line.id))) {
          throw invalid('inspection_incomplete', 'Give a condition for every line of the return, once');
        }
        await lines.reduce(async (previous, line) => {
          await previous;
          const condition = given.get(line.id) as ReturnCondition;
          await tx.returnItem.update({ where: { id: line.id }, data: { condition, disposition: DISPOSITION_FOR[condition] } });
        }, Promise.resolve());
        const note = input.note?.trim().slice(0, NOTE_MAX_LENGTH);
        await tx.return.update({ where: { id }, data: { status: 'inspected', inspectedAt: new Date(), processedById: staff.id, ...(note ? { note } : {}) } });
        await this.audit.record(
          { actorId: staff.id, ipAddress: staff.ipAddress ?? null, action: 'return.inspected', entityType: 'return', entityId: id, after: { conditions: Object.fromEntries(given) } },
          tx,
        );
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
    return this.view(id);
  }

  /** The one step that moves stock, exactly once (row lock + status check). */
  async approve(id: string, staff: ReturnStaff): Promise<ReturnView> {
    await this.prisma.$transaction(
      async (tx) => {
        const row = await this.lockReturn(tx, id);
        if (row.status !== 'inspected') throw conflict('not_inspected', row.status === 'restocked' || row.status === 'written_off' ? 'This return is already approved' : 'Inspect the return before approving it');
        const items = await tx.returnItem.findMany({ where: { returnId: id }, select: { variantId: true, quantity: true, disposition: true }, orderBy: { variantId: 'asc' } });
        const moving = items.filter((item) => LOCATION_FOR[item.disposition as ReturnDisposition] !== null);
        // Sorted by variant: the lock order every stock change uses, so concurrent changes never deadlock.
        await moving.reduce(async (previous, item) => {
          await previous;
          await this.inventory.adjust(
            { variantId: item.variantId, delta: item.quantity, reason: 'return_restock', location: LOCATION_FOR[item.disposition as ReturnDisposition] ?? 'MAIN', actorId: staff.id, referenceType: 'return', referenceId: id, note: item.disposition },
            tx,
          );
        }, Promise.resolve());
        const status: ReturnStatus = moving.length > 0 ? 'restocked' : 'written_off';
        await tx.return.update({ where: { id }, data: { status, approvedAt: new Date(), approvedById: staff.id } });
        await this.audit.record(
          { actorId: staff.id, ipAddress: staff.ipAddress ?? null, action: 'return.approved', entityType: 'return', entityId: id, after: { status, movements: moving.length, writtenOff: items.length - moving.length } },
          tx,
        );
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
    return this.view(id);
  }

  /** Every shipped line comes back, once per order. */
  private async createParcelReturn(tx: Tx, orderId: string, input: CreateReturnRequest, staff: ReturnStaff): Promise<string> {
    const existing = await tx.return.count({ where: { orderId, kind: { in: ['refusal', 'failed_delivery'] } } });
    if (existing > 0) throw conflict('return_exists', 'This parcel already has a return');
    const [started] = await tx.orderStatusHistory.findMany({ where: { orderId, field: 'status', toValue: 'returning' }, orderBy: { createdAt: 'desc' }, take: 1, select: { reasonCode: true } });
    const reason = started?.reasonCode ?? null;
    const kind: ReturnKind = reason === REFUSAL_REASON ? 'refusal' : 'failed_delivery';
    const lines = await tx.orderItem.findMany({ where: { orderId, fulfilledQty: { gt: 0 } }, select: { id: true, variantId: true, fulfilledQty: true, returnedQty: true } });
    // A line whose variant was deleted since cannot be put back in stock: it stays out of the return.
    const items = lines.flatMap((line) => (line.variantId && line.fulfilledQty > line.returnedQty ? [{ orderItemId: line.id, variantId: line.variantId, quantity: line.fulfilledQty - line.returnedQty }] : []));
    return this.insert(tx, orderId, kind, reason, items, input.note, staff);
  }

  /** Chosen lines, never more than delivered minus what other returns already claim. */
  private async createCustomerReturn(tx: Tx, orderId: string, input: CreateReturnRequest, staff: ReturnStaff): Promise<string> {
    if (!input.reason) throw invalid('reason_required', 'Say why the customer sends it back', { reason: 'Required' });
    if (!input.items || input.items.length === 0) throw invalid('items_required', 'Choose what comes back', { items: 'Required' });
    const lines = await tx.orderItem.findMany({ where: { orderId }, select: { id: true, variantId: true, fulfilledQty: true } });
    const claimed = await tx.returnItem.groupBy({ by: ['orderItemId'], where: { return: { orderId } }, _sum: { quantity: true } });
    const claimedOf = new Map(claimed.map((row) => [row.orderItemId, row._sum.quantity ?? 0]));
    const requested = new Map<string, number>();
    input.items.forEach((item) => requested.set(item.orderItemId, (requested.get(item.orderItemId) ?? 0) + item.quantity));
    const items = [...requested].map(([orderItemId, quantity]) => {
      const line = lines.find((candidate) => candidate.id === orderItemId);
      if (!line) throw invalid('unknown_line', 'This line is not part of the order', { items: 'Unknown line' });
      if (quantity > line.fulfilledQty - (claimedOf.get(orderItemId) ?? 0)) throw invalid('quantity_too_high', 'More than was delivered and not yet returned', { items: 'Quantity too high' });
      if (!line.variantId) throw conflict('variant_removed', 'This product variant no longer exists: it cannot be taken back into stock');
      return { orderItemId, variantId: line.variantId, quantity };
    });
    return this.insert(tx, orderId, 'customer_return', input.reason, items, input.note, staff);
  }

  private async insert(tx: Tx, orderId: string, kind: ReturnKind, reason: string | null, items: { orderItemId: string; variantId: string; quantity: number }[], note: string | undefined, staff: ReturnStaff): Promise<string> {
    if (items.length === 0) throw conflict('nothing_to_return', 'Everything on this order is already returned');
    const shipment = await tx.shipment.findFirst({ where: { orderId, kind: 'delivery' }, orderBy: { createdAt: 'desc' }, select: { id: true } });
    const created = await tx.return.create({
      data: { orderId, shipmentId: shipment?.id ?? null, kind, reason, status: 'announced', note: note?.trim().slice(0, NOTE_MAX_LENGTH) || null, processedById: staff.id, items: { create: items } },
      select: { id: true },
    });
    await this.audit.record({ actorId: staff.id, ipAddress: staff.ipAddress ?? null, action: 'return.created', entityType: 'return', entityId: created.id, after: { orderId, kind, lines: items.length } }, tx);
    return created.id;
  }

  /** A parcel back counts once received; a delivered order once every delivered unit is received back. */
  private async orderFullyBack(tx: Tx, orderId: string): Promise<boolean> {
    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true } });
    if (order.status === 'returning') return true;
    if (order.status !== 'delivered') return false;
    const lines = await tx.orderItem.findMany({ where: { orderId }, select: { fulfilledQty: true, returnedQty: true } });
    return lines.every((line) => line.returnedQty >= line.fulfilledQty);
  }

  private async lockReturn(tx: Tx, id: string): Promise<{ status: string; order_id: string }> {
    const [row] = await tx.$queryRaw<{ status: string; order_id: string }[]>`SELECT status, order_id FROM returns WHERE id = ${id}::uuid FOR UPDATE`;
    if (!row) throw notFound();
    return row;
  }

  private actorOf(staff: ReturnStaff) {
    return { type: 'staff' as const, user: { id: staff.id, permissions: staff.permissions }, ipAddress: staff.ipAddress ?? null };
  }

  private toView(row: ReturnRow): ReturnView {
    return {
      id: row.id,
      orderId: row.orderId,
      orderNumber: row.order.orderNumber,
      orderStatus: row.order.status,
      kind: row.kind as ReturnKind,
      status: row.status as ReturnStatus,
      reason: row.reason,
      note: row.note,
      items: row.items.map((item) => ({
        id: item.id,
        orderItemId: item.orderItemId,
        variantId: item.variantId,
        sku: item.orderItem.sku,
        title: [item.orderItem.productTitle, item.orderItem.variantTitle].filter(Boolean).join(' — '),
        quantity: item.quantity,
        condition: item.condition as ReturnCondition | null,
        disposition: item.disposition as ReturnDisposition | null,
      })),
      createdAt: row.createdAt.toISOString(),
      receivedAt: iso(row.receivedAt),
      inspectedAt: iso(row.inspectedAt),
      approvedAt: iso(row.approvedAt),
      approvedByName: row.approvedBy?.fullName ?? null,
    };
  }
}
