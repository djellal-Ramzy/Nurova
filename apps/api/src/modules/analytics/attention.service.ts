import { Injectable } from '@nestjs/common';
import type { AttentionCounts, AttentionKey, PermissionKey } from '@nuvora/contracts';
import { PrismaService } from '../../database/prisma.service.js';

/** Who may act on each item: an item is counted only for staff who can open its screen. */
const PERMISSION_FOR: Readonly<Record<AttentionKey, PermissionKey>> = {
  awaitingConfirmation: 'orders.confirm',
  callbacksDue: 'orders.confirm',
  heldForReview: 'orders.read',
  returnsToProcess: 'orders.read',
  unknownShipments: 'shipping.read',
  lowStock: 'inventory.read',
};

const OPEN_RETURN_STATUSES = ['received', 'inspected'];

/**
 * "Needs attention now" (spec §8.1): counts of what waits for staff at this
 * moment, whatever the dashboard's period.
 */
@Injectable()
export class AttentionService {
  constructor(private readonly prisma: PrismaService) {}

  async counts(permissions: ReadonlySet<PermissionKey>, now: Date = new Date()): Promise<AttentionCounts> {
    const counters: Readonly<Record<AttentionKey, () => Promise<number>>> = {
      // Callable now: not held, and no callback set for later.
      awaitingConfirmation: () =>
        this.prisma.order.count({ where: { status: 'awaiting_confirmation', confirmationStatus: { not: 'manual_review' }, OR: [{ callbackAt: null }, { callbackAt: { lte: now } }] } }),
      callbacksDue: () => this.prisma.order.count({ where: { status: 'awaiting_confirmation', callbackAt: { lte: now } } }),
      heldForReview: () => this.prisma.order.count({ where: { status: 'awaiting_confirmation', confirmationStatus: 'manual_review' } }),
      returnsToProcess: () => this.prisma.return.count({ where: { status: { in: OPEN_RETURN_STATUSES } } }),
      unknownShipments: () => this.prisma.shipment.count({ where: { status: 'creation_unknown' } }),
      lowStock: async () => {
        const [row] = await this.prisma.$queryRaw<{ count: number }[]>`
          SELECT COUNT(DISTINCT i.variant_id)::int AS count
            FROM inventory_items i JOIN product_variants v ON v.id = i.variant_id
           WHERE i.low_stock_threshold IS NOT NULL AND v.deleted_at IS NULL
             AND i.on_hand - i.reserved <= i.low_stock_threshold`;
        return row?.count ?? 0;
      },
    };
    const allowed = (Object.keys(counters) as AttentionKey[]).filter((key) => permissions.has(PERMISSION_FOR[key]));
    const values = await Promise.all(allowed.map((key) => counters[key]()));
    return Object.fromEntries(allowed.map((key, index) => [key, values[index] ?? 0]));
  }
}
