import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { InventoryLevel, StockMovementsPage, StockReason } from '@nuvora/contracts';
import type { Prisma } from '@nuvora/database';
import { PrismaService } from '../../database/prisma.service.js';

type Tx = Prisma.TransactionClient;

/** The one sellable location every variant's stock lives in (migration 0019). */
const MAIN_LOCATION_CODE = 'MAIN';

/** Where an adjustment lands: MAIN (sellable) or DAMAGED (returned damaged goods, migration 0021; never sold). */
export type StockLocationCode = typeof MAIN_LOCATION_CODE | 'DAMAGED';
const ORDER_REFERENCE = 'order';
const MOVEMENTS_PAGE_SIZE = 50;
const TRANSACTION_TIMEOUT_MS = 10_000;
const TRANSACTION_OPTIONS = { timeout: TRANSACTION_TIMEOUT_MS } as const;

type ChangeBy = { delta: number; setTo?: undefined } | { setTo: number; delta?: undefined };

export type StockAdjustment = {
  variantId: string;
  reason: StockReason;
  note?: string | null;
  /** Staff member behind the change; null for system changes. */
  actorId: string | null;
  referenceType?: string | null;
  referenceId?: string | null;
  /** MAIN when left out. */
  location?: StockLocationCode;
} & ChangeBy;

export type OrderReference = { orderId: string };

type LockedItem = { variantId: string; locationId: string; onHand: number; reserved: number; lowStockThreshold: number | null };

const insufficientStock = (): ConflictException =>
  new ConflictException({ message: 'Not enough stock for this change', code: 'insufficient_stock' });

const toLevel = (item: Omit<LockedItem, 'locationId'>): InventoryLevel => ({
  variantId: item.variantId,
  onHand: item.onHand,
  reserved: item.reserved,
  available: item.onHand - item.reserved,
  lowStockThreshold: item.lowStockThreshold,
});

const emptyLevel = (variantId: string): InventoryLevel => toLevel({ variantId, onHand: 0, reserved: 0, lowStockThreshold: null });

/**
 * The only writer of inventory_items. Every change locks the item row
 * (FOR UPDATE, created on demand at the MAIN location), so concurrent
 * changes queue instead of overwriting each other, and every on-hand change
 * leaves a stock_movements row. Reservations live in stock_reservations and
 * move `reserved`, not `on_hand`; committing one is the sale movement.
 */
@Injectable()
export class InventoryService {
  constructor(private readonly prisma: PrismaService) {}

  async adjust(input: StockAdjustment, tx?: Tx): Promise<InventoryLevel> {
    return this.within(tx, (client) => this.applyAdjustment(client, input));
  }

  async setLowStockThreshold(variantId: string, threshold: number | null): Promise<InventoryLevel> {
    return this.within(undefined, async (tx) => {
      await this.requireVariant(tx, variantId);
      const item = await this.lockItem(tx, variantId);
      await tx.inventoryItem.update({ where: this.keyOf(item), data: { lowStockThreshold: threshold } });
      return toLevel({ ...item, lowStockThreshold: threshold });
    });
  }

  /**
   * Holds `quantity` for an order and returns how much was held. A variant
   * that allows backorder holds what is there and accepts the rest; an
   * untracked one holds nothing.
   */
  async reserve(variantId: string, quantity: number, reference: OrderReference, tx: Tx): Promise<number> {
    const variant = await this.requireVariant(tx, variantId);
    if (!variant.trackInventory) return 0;
    const item = await this.lockItem(tx, variantId);
    const available = item.onHand - item.reserved;
    if (quantity > available && !variant.allowBackorder) throw insufficientStock();
    const held = Math.min(quantity, available);
    await tx.inventoryItem.update({ where: this.keyOf(item), data: { reserved: { increment: held } } });
    await tx.stockReservation.create({ data: { variantId, orderId: reference.orderId, quantity: held } });
    return held;
  }

  /** Gives back what an order held (cancelled or expired order). */
  async release(variantId: string, reference: OrderReference, tx: Tx): Promise<void> {
    const item = await this.lockItem(tx, variantId);
    const held = await this.closeReservations(tx, variantId, reference, 'released');
    await tx.inventoryItem.update({ where: this.keyOf(item), data: { reserved: { decrement: held } } });
  }

  /** Turns what an order held into a sale: on hand and reserved both drop. */
  async commit(variantId: string, reference: OrderReference, tx: Tx): Promise<void> {
    const item = await this.lockItem(tx, variantId);
    const held = await this.closeReservations(tx, variantId, reference, 'consumed');
    if (held === 0) return;
    await tx.inventoryItem.update({
      where: this.keyOf(item),
      data: { onHand: { decrement: held }, reserved: { decrement: held } },
    });
    await tx.stockMovement.create({
      data: {
        variantId,
        locationId: item.locationId,
        delta: -held,
        reason: 'sale',
        referenceType: ORDER_REFERENCE,
        referenceId: reference.orderId,
      },
    });
  }

  /** Stock at the default location; a variant that never had any reads as zero. */
  async levels(variantIds: readonly string[]): Promise<Map<string, InventoryLevel>> {
    const rows = await this.prisma.inventoryItem.findMany({
      where: { variantId: { in: [...variantIds] }, location: { code: MAIN_LOCATION_CODE } },
      select: { variantId: true, onHand: true, reserved: true, lowStockThreshold: true },
    });
    const found = new Map(rows.map((row) => [row.variantId, toLevel(row)]));
    return new Map(variantIds.map((id) => [id, found.get(id) ?? emptyLevel(id)]));
  }

  async movements(variantId: string, page: number): Promise<StockMovementsPage> {
    const where = { variantId } satisfies Prisma.StockMovementWhereInput;
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.stockMovement.findMany({
        where,
        orderBy: { id: 'desc' },
        skip: (page - 1) * MOVEMENTS_PAGE_SIZE,
        take: MOVEMENTS_PAGE_SIZE,
        include: { actor: { select: { id: true, email: true, fullName: true } } },
      }),
      this.prisma.stockMovement.count({ where }),
    ]);
    return {
      items: rows.map((row) => ({
        id: String(row.id),
        delta: row.delta,
        // Only this service writes the column, always with a StockReason.
        reason: row.reason as StockReason,
        note: row.note,
        referenceType: row.referenceType,
        referenceId: row.referenceId,
        actor: row.actor,
        createdAt: row.createdAt.toISOString(),
      })),
      total,
      page,
      pageSize: MOVEMENTS_PAGE_SIZE,
    };
  }

  private async applyAdjustment(tx: Tx, input: StockAdjustment): Promise<InventoryLevel> {
    await this.requireVariant(tx, input.variantId);
    const item = await this.lockItem(tx, input.variantId, input.location ?? MAIN_LOCATION_CODE);
    const delta = input.setTo === undefined ? input.delta : input.setTo - item.onHand;
    if (delta === 0) return toLevel(item);
    // Stock already promised to orders cannot be adjusted away.
    if (item.onHand + delta < item.reserved) throw insufficientStock();
    await tx.inventoryItem.update({ where: this.keyOf(item), data: { onHand: { increment: delta } } });
    await tx.stockMovement.create({
      data: {
        variantId: input.variantId,
        locationId: item.locationId,
        delta,
        reason: input.reason,
        note: input.note ?? null,
        actorId: input.actorId,
        referenceType: input.referenceType ?? null,
        referenceId: input.referenceId ?? null,
      },
    });
    return toLevel({ ...item, onHand: item.onHand + delta });
  }

  /** Marks an order's active reservations for the variant and returns the quantity they held. */
  private async closeReservations(tx: Tx, variantId: string, reference: OrderReference, status: 'released' | 'consumed'): Promise<number> {
    const where = { variantId, orderId: reference.orderId, status: 'active' } satisfies Prisma.StockReservationWhereInput;
    const { _sum } = await tx.stockReservation.aggregate({ where, _sum: { quantity: true } });
    await tx.stockReservation.updateMany({ where, data: { status } });
    return _sum.quantity ?? 0;
  }

  private async requireVariant(tx: Tx, variantId: string): Promise<{ trackInventory: boolean; allowBackorder: boolean }> {
    const variant = await tx.productVariant.findFirst({
      where: { id: variantId, deletedAt: null },
      select: { trackInventory: true, allowBackorder: true },
    });
    if (!variant) throw new NotFoundException('Variant not found');
    return variant;
  }

  /** Creates the item at the location (MAIN by default) if missing, then locks it until the transaction ends. */
  private async lockItem(tx: Tx, variantId: string, locationCode: StockLocationCode = MAIN_LOCATION_CODE): Promise<LockedItem> {
    const location = await tx.inventoryLocation.findUniqueOrThrow({ where: { code: locationCode }, select: { id: true } });
    await tx.$executeRaw`
      INSERT INTO inventory_items (variant_id, location_id, updated_at)
      VALUES (${variantId}::uuid, ${location.id}::uuid, now())
      ON CONFLICT DO NOTHING`;
    const [row] = await tx.$queryRaw<Omit<LockedItem, 'variantId' | 'locationId'>[]>`
      SELECT on_hand AS "onHand", reserved, low_stock_threshold AS "lowStockThreshold"
        FROM inventory_items
       WHERE variant_id = ${variantId}::uuid AND location_id = ${location.id}::uuid
         FOR UPDATE`;
    return { ...row, variantId, locationId: location.id };
  }

  private keyOf(item: LockedItem): Prisma.InventoryItemWhereUniqueInput {
    return { variantId_locationId: { variantId: item.variantId, locationId: item.locationId } };
  }

  private async within<T>(tx: Tx | undefined, work: (client: Tx) => Promise<T>): Promise<T> {
    if (tx) return work(tx);
    return this.prisma.$transaction(work, TRANSACTION_OPTIONS);
  }
}
