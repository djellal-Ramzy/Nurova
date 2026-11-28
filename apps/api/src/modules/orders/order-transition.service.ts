import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  CANCEL_REASONS,
  RETURN_REASONS,
  type ConfirmationMethod,
  type OrderAction,
  type OrderStatus,
  type PermissionKey,
} from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { currentRequestContext } from '../../common/request-context/request-context.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { NotificationService } from '../notifications/notification.service.js';
import { canPerform, carrierPath, findRule, type OrderEvent, type TransitionActor, type TransitionRule } from './state-machine/transitions.js';
import { TransitionEffects, type EffectContext, type LockedOrder, type OrderChanges } from './transition-effects.js';

type Tx = Prisma.TransactionClient;

/** Who asks for the change. Staff carry their id and permissions (from the request). */
export type OrderActor =
  | { type: 'staff'; user: { id: string; permissions: ReadonlySet<PermissionKey> }; ipAddress?: string | null }
  | { type: 'customer'; customerAccountId: string | null }
  | { type: 'system' }
  | { type: 'carrier' };

export type TransitionRequest = {
  orderId: string;
  action: OrderAction;
  actor: OrderActor;
  /** Required for cancel (CANCEL_REASONS) and start_return (RETURN_REASONS). */
  reasonCode?: string;
  comment?: string;
  /** Staff edits from a screen: refused with 409 stale_order when the order changed since it was read. */
  expectedVersion?: number;
  confirmationMethod?: ConfirmationMethod;
  metadata?: Record<string, unknown>;
};

export type TransitionResult =
  | { applied: true; status: OrderStatus; version: number; steps: string[]; events: OrderEvent[] }
  /** Carrier events only: late, duplicated or backwards — recorded on the shipment, ignored for the order. */
  | { applied: false; reason: 'not_allowed'; status: OrderStatus };

const TRANSACTION_TIMEOUT_MS = 15_000;
const TRACKED_FIELDS = [
  ['confirmationStatus', 'confirmation_status'],
  ['paymentStatus', 'payment_status'],
  ['fulfillmentStatus', 'fulfillment_status'],
] as const;

/** Defaults when an actor other than staff gives no reason. */
const DEFAULT_REASON: Readonly<Record<'cancel' | 'return', Partial<Record<OrderActor['type'], string>>>> = {
  cancel: { customer: 'customer_request', system: 'unreachable' },
  return: { carrier: 'other' },
};
const REASONS: Readonly<Record<'cancel' | 'return', readonly string[]>> = { cancel: CANCEL_REASONS, return: RETURN_REASONS };

const notAllowed = (status: string, action: OrderAction): ConflictException =>
  new ConflictException({ message: `Cannot ${action.replaceAll('_', ' ')} an order that is ${status.replaceAll('_', ' ')}`, code: 'transition_not_allowed' });

const toTransitionActor = (actor: OrderActor): TransitionActor =>
  actor.type === 'staff' ? { type: 'staff', permissions: actor.user.permissions } : { type: actor.type };

/**
 * The only writer of orders.status. Each change locks the order row, checks
 * the transition table (actor, permission, reason, data guards), moves the
 * status with a compare-and-set on status and version, applies the step's
 * effects (stock, payment, timestamps, customer counters) and writes one
 * history row per changed field — all in one transaction. Carrier events
 * that skip states replay the missing forward steps in order; late or
 * backwards ones are ignored, never applied.
 */
@Injectable()
export class OrderTransitionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly effects: TransitionEffects,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
  ) {}

  async apply(request: TransitionRequest, tx?: Tx): Promise<TransitionResult> {
    if (tx) return this.applyWith(tx, request);
    return this.prisma.$transaction((client) => this.applyWith(client, request), { timeout: TRANSACTION_TIMEOUT_MS });
  }

  private async applyWith(tx: Tx, request: TransitionRequest): Promise<TransitionResult> {
    const order = await this.lock(tx, request.orderId);
    if (request.expectedVersion !== undefined && request.expectedVersion !== order.version) {
      throw new ConflictException({ message: 'The order changed since you opened it; reload it', code: 'stale_order' });
    }
    const status = order.status as OrderStatus;
    const steps = this.plan(status, request);
    if (!steps) return { applied: false, reason: 'not_allowed', status };

    const reasonCode = this.reasonFor(steps, request);
    const context: EffectContext = {
      actorType: request.actor.type,
      reasonCode,
      comment: request.comment?.trim() || null,
      confirmationMethod: request.confirmationMethod ?? null,
      now: new Date(),
    };
    const final = await steps.reduce<Promise<LockedOrder>>(async (previous, rule) => this.step(tx, await previous, rule, request, context), Promise.resolve(order));
    const events = steps.flatMap((rule) => (rule.event ? [rule.event] : []));
    // Customer messages for this change, in its transaction; the version tells repeats apart (a second failed delivery).
    await events.reduce(async (previous, event) => {
      await previous;
      await this.notifications.emit(tx, { orderId: order.id, event, occurrence: `v${final.version}` });
    }, Promise.resolve());
    return {
      applied: true,
      status: final.status as OrderStatus,
      version: final.version,
      steps: steps.map((rule) => rule.id),
      events,
    };
  }

  /** The rules to apply in order, or null for an ignorable carrier event. Throws when the actor may not. */
  private plan(status: OrderStatus, request: TransitionRequest): TransitionRule[] | null {
    const actor = toTransitionActor(request.actor);
    if (actor.type === 'carrier') {
      const path = carrierPath(status, request.action);
      if (!path) return null;
      // carrierPath only returns moves the table allows, so each step's rule exists.
      return path.reduce<{ at: OrderStatus; rules: TransitionRule[] }>(
        (walk, action) => {
          const rule = findRule(action, walk.at) as TransitionRule;
          return { at: rule.to, rules: [...walk.rules, rule] };
        },
        { at: status, rules: [] },
      ).rules;
    }
    const rule = findRule(request.action, status);
    if (!rule) throw notAllowed(status, request.action);
    if (canPerform(rule, status, actor)) return [rule];
    if (actor.type === 'staff' && rule.actors.staff && !rule.actors.staff.onlyFrom) {
      throw new ForbiddenException({ message: 'Your role does not allow this change', code: 'missing_permission' });
    }
    throw notAllowed(status, request.action);
  }

  private reasonFor(steps: readonly TransitionRule[], request: TransitionRequest): string | null {
    const kind = steps.find((rule) => rule.reason)?.reason;
    if (!kind) return request.reasonCode ?? null;
    const reason = request.reasonCode ?? DEFAULT_REASON[kind][request.actor.type];
    if (!reason || !REASONS[kind].includes(reason)) {
      throw new BadRequestException({ message: `Give a reason: one of ${REASONS[kind].join(', ')}`, code: 'invalid_reason' });
    }
    return reason;
  }

  private async step(tx: Tx, order: LockedOrder, rule: TransitionRule, request: TransitionRequest, context: EffectContext): Promise<LockedOrder> {
    await rule.guards.reduce(async (previous, guard) => {
      await previous;
      await this.effects.checkGuard(tx, guard, order, context);
    }, Promise.resolve());
    const changes = await this.effects.apply(tx, rule.effects, order, context);
    const { count } = await tx.order.updateMany({
      where: { id: order.id, status: order.status, version: order.version },
      data: { ...changes, status: rule.to, version: { increment: 1 } },
    });
    if (count !== 1) throw new ConflictException({ message: 'The order changed meanwhile; reload it', code: 'stale_order' });
    const next: LockedOrder = { ...order, ...this.trackedValues(order, changes), status: rule.to, version: order.version + 1 };
    await this.recordHistory(tx, order, next, rule, request, context);
    return next;
  }

  private trackedValues(order: LockedOrder, changes: OrderChanges): Pick<LockedOrder, 'confirmationStatus' | 'paymentStatus' | 'fulfillmentStatus'> {
    return {
      confirmationStatus: changes.confirmationStatus ?? order.confirmationStatus,
      paymentStatus: changes.paymentStatus ?? order.paymentStatus,
      fulfillmentStatus: changes.fulfillmentStatus ?? order.fulfillmentStatus,
    };
  }

  private async recordHistory(tx: Tx, before: LockedOrder, after: LockedOrder, rule: TransitionRule, request: TransitionRequest, context: EffectContext): Promise<void> {
    const { actor } = request;
    const common = {
      orderId: before.id,
      source: actor.type,
      actorId: actor.type === 'staff' ? actor.user.id : null,
      customerAccountId: actor.type === 'customer' ? actor.customerAccountId : null,
      reasonCode: context.reasonCode,
      comment: context.comment,
      requestId: currentRequestContext()?.requestId ?? null,
    };
    const fieldRows = TRACKED_FIELDS.filter(([key]) => before[key] !== after[key]).map(([key, field]) => ({ ...common, field, fromValue: before[key], toValue: after[key] }));
    await tx.orderStatusHistory.createMany({
      data: [
        { ...common, field: 'status', fromValue: before.status, toValue: after.status, metadata: { rule: rule.id, ...request.metadata } as Prisma.InputJsonValue },
        ...fieldRows,
      ],
    });
    if (actor.type === 'staff') {
      await this.audit.record(
        {
          actorId: actor.user.id,
          ipAddress: actor.ipAddress ?? null,
          action: 'order.status_changed',
          entityType: 'order',
          entityId: before.id,
          before: { status: before.status, version: before.version },
          after: { status: after.status, version: after.version, rule: rule.id, reasonCode: context.reasonCode },
        },
        tx,
      );
    }
  }

  private async lock(tx: Tx, orderId: string): Promise<LockedOrder> {
    const [row] = await tx.$queryRaw<LockedOrder[]>`
      SELECT id, status, version, confirmation_status AS "confirmationStatus", payment_status AS "paymentStatus",
             fulfillment_status AS "fulfillmentStatus", customer_id AS "customerId",
             shipping_phone_e164 AS "shippingPhoneE164", total
        FROM orders WHERE id = ${orderId}::uuid
         FOR UPDATE`;
    if (!row) throw new NotFoundException({ message: 'Order not found', code: 'order_not_found' });
    return row;
  }
}
