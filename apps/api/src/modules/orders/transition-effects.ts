import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { ConfirmationMethod } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { releaseUses } from '../discounts/discount-usage.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { ENDED_SHIPMENT_STATUSES, NOT_REGISTERED_SHIPMENT_STATUSES } from './state-machine/shipment-liveness.js';
import type { TransitionEffect, TransitionGuard } from './state-machine/transitions.js';

type Tx = Prisma.TransactionClient;

/** The order row as the transition reads it, under its row lock. */
export type LockedOrder = {
  id: string;
  status: string;
  version: number;
  confirmationStatus: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  customerId: string;
  shippingPhoneE164: string;
  total: Prisma.Decimal;
};

export type EffectContext = {
  actorType: 'staff' | 'customer' | 'system' | 'carrier';
  reasonCode: string | null;
  comment: string | null;
  confirmationMethod: ConfirmationMethod | null;
  now: Date;
};

/** Column changes on the order produced by a step's effects. */
export type OrderChanges = Prisma.OrderUpdateManyMutationInput & {
  confirmationStatus?: string;
  paymentStatus?: string;
  fulfillmentStatus?: string;
};

const DEFAULT_CONFIRMATION_METHOD: Readonly<Record<EffectContext['actorType'], ConfirmationMethod | null>> = {
  staff: 'staff_call',
  system: 'auto_policy',
  customer: 'phone_code',
  carrier: null,
};

type RiskCounter = 'confirmedOrders' | 'cancelledOrders' | 'deliveredOrders' | 'refusedOrders' | 'failedDeliveries';

/**
 * The data checks and side effects of the order state machine, always run
 * inside the caller's transaction with the order row locked. Stock only
 * moves through InventoryService.
 */
@Injectable()
export class TransitionEffects {
  constructor(private readonly inventory: InventoryService) {}

  async checkGuard(tx: Tx, guard: TransitionGuard, order: LockedOrder, context: EffectContext): Promise<void> {
    if (guard === 'review_hold') return this.checkReviewHold(tx, order, context);
    if (guard === 'live_shipment') {
      if (!(await this.hasShipment(tx, order.id, NOT_REGISTERED_SHIPMENT_STATUSES))) {
        throw new ConflictException({ message: 'The order has no shipment accepted by a carrier yet', code: 'no_shipment' });
      }
      return;
    }
    // no_live_shipment and shipment_cancelled: nothing may still hold the order at a carrier.
    if (await this.hasShipment(tx, order.id, ENDED_SHIPMENT_STATUSES)) {
      throw new ConflictException({ message: 'Cancel the shipment with the carrier first', code: 'live_shipment' });
    }
  }

  /** Applies a step's effects and returns the order columns they change. */
  async apply(tx: Tx, effects: readonly TransitionEffect[], order: LockedOrder, context: EffectContext): Promise<OrderChanges> {
    return effects.reduce<Promise<OrderChanges>>(async (previous, effect) => ({ ...(await previous), ...(await this.applyOne(tx, effect, order, context)) }), Promise.resolve({}));
  }

  private async applyOne(tx: Tx, effect: TransitionEffect, order: LockedOrder, context: EffectContext): Promise<OrderChanges> {
    return this.effects[effect](tx, order, context);
  }

  /** One implementation per effect of the table (the type makes a missing one a compile error). */
  private readonly effects: Readonly<Record<TransitionEffect, (tx: Tx, order: LockedOrder, context: EffectContext) => Promise<OrderChanges>>> = {
    confirm: async (tx, order, context) => {
      await this.count(tx, order, 'confirmedOrders');
      return { confirmedAt: context.now, confirmationStatus: 'confirmed', confirmationMethod: context.confirmationMethod ?? DEFAULT_CONFIRMATION_METHOD[context.actorType] };
    },
    cancel: async (tx, order, context) => {
      await this.count(tx, order, 'cancelledOrders');
      // A cancelled order gives its discount use back (spec §6.6); delivered, refused or returned ones keep it.
      await releaseUses(tx, order.id);
      return { cancelledAt: context.now, cancelReason: context.reasonCode, ...(order.confirmationStatus === 'confirmed' ? {} : { confirmationStatus: 'cancelled' }) };
    },
    release_stock: async (tx, order) => {
      await this.forEachReservedVariant(tx, order.id, (variantId) => this.inventory.release(variantId, { orderId: order.id }, tx));
      return {};
    },
    void_payment: async (tx, order) => {
      await this.settleCod(tx, order.id, { status: 'cancelled' });
      return { paymentStatus: 'voided' };
    },
    ship: async (tx, order, context) => {
      await tx.$executeRaw`UPDATE order_items SET fulfilled_qty = quantity WHERE order_id = ${order.id}::uuid`;
      return { shippedAt: context.now, fulfillmentStatus: 'fulfilled' };
    },
    commit_stock: async (tx, order) => {
      await this.forEachReservedVariant(tx, order.id, (variantId) => this.inventory.commit(variantId, { orderId: order.id }, tx));
      return {};
    },
    deliver: async (tx, order, context) => {
      await this.count(tx, order, 'deliveredOrders', order.total);
      return { deliveredAt: context.now };
    },
    collect_payment: async (tx, order, context) => {
      await this.collectCod(tx, order.id, context.now);
      return { paymentStatus: 'collected' };
    },
    fail_payment: async (tx, order) => {
      await this.settleCod(tx, order.id, { status: 'failed' });
      return { paymentStatus: 'failed' };
    },
    record_return: async (tx, order, context) => {
      await this.count(tx, order, context.reasonCode === 'refused' ? 'refusedOrders' : 'failedDeliveries');
      return {};
    },
    returned: async (_tx, _order, context) => ({ returnedAt: context.now }),
  };

  /**
   * Held orders (fraud review, or a phone on a "no cash on delivery"
   * watchlist entry) are confirmed by staff only, who must say why.
   */
  private async checkReviewHold(tx: Tx, order: LockedOrder, context: EffectContext): Promise<void> {
    const blocked = await tx.watchlistEntry.count({
      where: { phoneE164: order.shippingPhoneE164, severity: 'block_cod', liftedAt: null, expiresAt: { gt: context.now } },
    });
    if (order.confirmationStatus !== 'manual_review' && blocked === 0) return;
    if (context.actorType !== 'staff') throw new ConflictException({ message: 'This order is held for review by staff', code: 'review_hold' });
    if (!context.comment?.trim()) throw new BadRequestException({ message: 'Say why this held order is confirmed', code: 'override_comment_required' });
  }

  private async hasShipment(tx: Tx, orderId: string, excluded: readonly string[]): Promise<boolean> {
    return (await tx.shipment.count({ where: { orderId, kind: 'delivery', status: { notIn: [...excluded] } } })) > 0;
  }

  /** Sorted by variant id: the same lock order as order creation, so concurrent orders never deadlock. */
  private async forEachReservedVariant(tx: Tx, orderId: string, work: (variantId: string) => Promise<void>): Promise<void> {
    const rows = await tx.stockReservation.findMany({ where: { orderId, status: 'active' }, distinct: ['variantId'], select: { variantId: true }, orderBy: { variantId: 'asc' } });
    await rows.reduce(async (previous, row) => {
      await previous;
      await work(row.variantId);
    }, Promise.resolve());
  }

  private async settleCod(tx: Tx, orderId: string, data: { status: 'cancelled' | 'failed' }): Promise<void> {
    await tx.payment.updateMany({ where: { orderId, method: 'cod', status: 'pending' }, data });
  }

  private async collectCod(tx: Tx, orderId: string, now: Date): Promise<void> {
    await tx.$executeRaw`
      UPDATE payments SET status = 'collected', collected_amount = amount, collected_at = ${now}, updated_at = ${now}
       WHERE order_id = ${orderId}::uuid AND method = 'cod' AND status = 'pending'`;
  }

  private async count(tx: Tx, order: LockedOrder, counter: RiskCounter, deliveredAmount?: Prisma.Decimal): Promise<void> {
    const amount = deliveredAmount ? { deliveredAmount: { increment: deliveredAmount } } : {};
    await tx.customerRiskProfile.upsert({
      where: { customerId: order.customerId },
      create: { customerId: order.customerId, [counter]: 1, ...(deliveredAmount ? { deliveredAmount } : {}) },
      update: { [counter]: { increment: 1 }, ...amount },
    });
  }
}
