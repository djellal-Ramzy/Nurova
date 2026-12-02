import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  CallOutcome,
  CancelReason,
  ConfirmationQueueItem,
  ConfirmationStatus,
  DeliveryMode,
  OrderStatus,
  PermissionKey,
  RecordCallRequest,
  RecordCallResult,
} from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { OrderTransitionService, type OrderActor } from '../orders/order-transition.service.js';
import { SettingsService } from '../settings/settings.service.js';

type Tx = Prisma.TransactionClient;

/** The agent asking: a staff user with the permissions of their role. */
export type Agent = { id: string; permissions: ReadonlySet<PermissionKey>; ipAddress: string | null };

const MS_PER_MINUTE = 60_000;
const MONEY_DECIMALS = 2;
const TRANSACTION_TIMEOUT_MS = 15_000;
/** Outcomes that count towards confirmation.maxCallAttempts (the customer could not be reached). */
const UNREACHED: ReadonlySet<CallOutcome> = new Set(['no_answer', 'invalid_phone']);

const QUEUE_ORDER = {
  items: { orderBy: { id: 'asc' }, select: { productTitle: true, variantTitle: true, sku: true, quantity: true, lineTotal: true } },
  stopDesk: { select: { name: true } },
  verifications: { orderBy: { attemptNo: 'asc' }, include: { agent: { select: { fullName: true } } } },
  notes: { orderBy: { createdAt: 'asc' }, include: { author: { select: { fullName: true } } } },
} satisfies Prisma.OrderInclude;

type QueueOrder = Prisma.OrderGetPayload<{ include: typeof QUEUE_ORDER }>;
type LockRow = { id: string; status: string; attemptCount: number; assignedAgentId: string | null; lockedAt: Date | null; confirmationStatus: string };

const money = (value: Prisma.Decimal): string => value.toFixed(MONEY_DECIMALS);
const notFound = (): NotFoundException => new NotFoundException({ message: 'Order not found', code: 'order_not_found' });

/**
 * The staff confirmation queue (spec §7.1). `next` hands out one order per
 * agent: the order the agent already holds, else a due callback, else the
 * oldest awaiting order; rows are claimed with FOR UPDATE SKIP LOCKED, so two
 * agents never get the same order, and a lock older than
 * confirmation.callLockMinutes can be taken over. Calls are recorded in
 * verification_attempts and drive the order through OrderTransitionService.
 */
@Injectable()
export class ConfirmationQueueService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transitions: OrderTransitionService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  async next(agent: Agent, now = new Date()): Promise<ConfirmationQueueItem | null> {
    const { callLockMinutes, maxCallAttempts } = await this.settings.get('confirmation');
    const staleBefore = new Date(now.getTime() - callLockMinutes * MS_PER_MINUTE);
    const orderId = await this.prisma.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM orders
         WHERE status = 'awaiting_confirmation'
           AND (assigned_agent_id = ${agent.id}::uuid OR locked_at IS NULL OR locked_at < ${staleBefore})
           AND (callback_at IS NULL OR callback_at <= ${now} OR assigned_agent_id = ${agent.id}::uuid)
         ORDER BY (assigned_agent_id = ${agent.id}::uuid AND locked_at >= ${staleBefore}) DESC NULLS LAST,
                  (callback_at IS NOT NULL) DESC, callback_at ASC NULLS LAST, created_at ASC
         LIMIT 1
           FOR UPDATE SKIP LOCKED`;
      if (!row) return null;
      await tx.order.update({ where: { id: row.id }, data: { assignedAgentId: agent.id, lockedAt: now } });
      return row.id;
    });
    if (!orderId) return null;
    return this.item(orderId, maxCallAttempts, new Date(now.getTime() + callLockMinutes * MS_PER_MINUTE));
  }

  /** Gives the order back to the queue (only the agent holding it). */
  async release(orderId: string, agent: Agent): Promise<void> {
    const { count } = await this.prisma.order.updateMany({ where: { id: orderId, assignedAgentId: agent.id }, data: { assignedAgentId: null, lockedAt: null } });
    if (count === 0) throw new ConflictException({ message: 'You do not hold this order', code: 'not_locked' });
  }

  async recordCall(orderId: string, agent: Agent, input: RecordCallRequest, now = new Date()): Promise<RecordCallResult> {
    this.validate(input);
    const { callLockMinutes, maxCallAttempts } = await this.settings.get('confirmation');
    const staleBefore = new Date(now.getTime() - callLockMinutes * MS_PER_MINUTE);
    const result = await this.prisma.$transaction(
      async (tx) => {
        const order = await this.lockOrder(tx, orderId);
        if (order.status !== 'awaiting_confirmation') throw new ConflictException({ message: 'This order is no longer awaiting confirmation', code: 'not_awaiting_confirmation' });
        if (order.assignedAgentId !== agent.id || !order.lockedAt || order.lockedAt < staleBefore) {
          throw new ConflictException({ message: 'Take the order from the queue before recording a call', code: 'not_locked' });
        }
        const attemptNo = order.attemptCount + 1;
        await tx.verificationAttempt.create({
          data: {
            orderId,
            agentId: agent.id,
            channel: 'call',
            outcome: input.outcome,
            attemptNo,
            durationSec: input.durationSec ?? null,
            callbackAt: input.callbackAt ? new Date(input.callbackAt) : null,
            changes: (input.changes ?? undefined) as Prisma.InputJsonValue | undefined,
            note: input.note?.trim() || null,
          },
        });
        await tx.order.update({ where: { id: orderId }, data: { attemptCount: attemptNo, assignedAgentId: null, lockedAt: null } });
        return this.applyOutcome(tx, order, agent, input, attemptNo, maxCallAttempts);
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
    await this.audit.record({
      actorId: agent.id,
      ipAddress: agent.ipAddress,
      action: 'order.call_recorded',
      entityType: 'order',
      entityId: orderId,
      after: { outcome: input.outcome, attemptNo: result.attemptCount, durationSec: input.durationSec ?? null, status: result.status, cancelledAsUnreachable: result.cancelledAsUnreachable },
    });
    return result;
  }

  async addNote(orderId: string, agent: Agent, body: string): Promise<void> {
    const text = body.trim();
    if (!text) throw new BadRequestException({ message: 'Write the note', code: 'empty_note' });
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, select: { id: true } });
    if (!order) throw notFound();
    await this.prisma.orderNote.create({ data: { orderId, authorId: agent.id, body: text } });
    await this.audit.record({ actorId: agent.id, ipAddress: agent.ipAddress, action: 'order.note_added', entityType: 'order', entityId: orderId, after: { length: text.length } });
  }

  private validate(input: RecordCallRequest): void {
    if (input.outcome === 'callback' && !input.callbackAt) throw new BadRequestException({ message: 'Choose when to call back', code: 'callback_time_required' });
    if (input.outcome === 'cancelled' && !input.cancelReason) throw new BadRequestException({ message: 'Choose why the order is cancelled', code: 'cancel_reason_required' });
  }

  private async applyOutcome(tx: Tx, order: LockRow, agent: Agent, input: RecordCallRequest, attemptNo: number, maxAttempts: number): Promise<RecordCallResult> {
    const staff: OrderActor = { type: 'staff', user: { id: agent.id, permissions: agent.permissions }, ipAddress: agent.ipAddress };
    const comment = input.note?.trim() || undefined;
    let cancelledAsUnreachable = false;

    if (input.outcome === 'confirmed' || input.outcome === 'confirmed_modified') {
      await this.transitions.apply({ orderId: order.id, action: 'confirm', actor: staff, confirmationMethod: 'staff_call', comment, metadata: { callAttempt: attemptNo, outcome: input.outcome } }, tx);
    } else if (input.outcome === 'cancelled') {
      await this.transitions.apply({ orderId: order.id, action: 'cancel', actor: staff, reasonCode: input.cancelReason as CancelReason, comment }, tx);
    } else if (input.outcome === 'callback') {
      await this.setConfirmationStatus(tx, order, 'callback', agent, { callbackAt: new Date(input.callbackAt ?? '') });
    } else if (input.outcome === 'suspicious') {
      await this.setConfirmationStatus(tx, order, 'manual_review', agent, {});
    } else if (UNREACHED.has(input.outcome) && attemptNo >= maxAttempts) {
      // The last allowed attempt failed: the system cancels as unreachable (T3), releasing the stock.
      await this.transitions.apply({ orderId: order.id, action: 'cancel', actor: { type: 'system' }, reasonCode: 'unreachable', metadata: { callAttempts: attemptNo } }, tx);
      cancelledAsUnreachable = true;
    }

    const after = await tx.order.findUniqueOrThrow({ where: { id: order.id }, select: { status: true, confirmationStatus: true, attemptCount: true, callbackAt: true } });
    return {
      status: after.status as OrderStatus,
      confirmationStatus: after.confirmationStatus as ConfirmationStatus,
      attemptCount: after.attemptCount,
      callbackAt: after.callbackAt?.toISOString() ?? null,
      cancelledAsUnreachable,
    };
  }

  /** Waiting states that do not move orders.status: callback and review are recorded in the status history too. */
  private async setConfirmationStatus(tx: Tx, order: LockRow, next: ConfirmationStatus, agent: Agent, extra: { callbackAt?: Date }): Promise<void> {
    await tx.order.update({ where: { id: order.id }, data: { confirmationStatus: next, ...(extra.callbackAt ? { callbackAt: extra.callbackAt } : {}), version: { increment: 1 } } });
    if (order.confirmationStatus === next) return;
    await tx.orderStatusHistory.create({ data: { orderId: order.id, field: 'confirmation_status', fromValue: order.confirmationStatus, toValue: next, actorId: agent.id, source: 'staff' } });
  }

  private async lockOrder(tx: Tx, orderId: string): Promise<LockRow> {
    const [row] = await tx.$queryRaw<LockRow[]>`
      SELECT id, status, attempt_count AS "attemptCount", assigned_agent_id AS "assignedAgentId", locked_at AS "lockedAt", confirmation_status AS "confirmationStatus"
        FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    if (!row) throw notFound();
    return row;
  }

  private async item(orderId: string, maxAttempts: number, lockedUntil: Date): Promise<ConfirmationQueueItem> {
    const order: QueueOrder = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: QUEUE_ORDER });
    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      version: order.version,
      status: order.status as OrderStatus,
      confirmationStatus: order.confirmationStatus as ConfirmationStatus,
      createdAt: order.createdAt.toISOString(),
      held: order.confirmationStatus === 'manual_review' || order.holdReason !== null,
      holdReason: order.holdReason,
      riskLevel: order.riskLevel,
      customer: { fullName: order.shippingFullName, phone: order.shippingPhoneE164, phoneAlt: order.shippingPhoneAlt },
      delivery: { mode: order.deliveryMode as DeliveryMode, wilayaName: order.wilayaName, communeName: order.communeName, addressLine: order.addressLine, stopDeskName: order.stopDesk?.name ?? null },
      items: order.items.map((item) => ({ title: item.productTitle, variantTitle: item.variantTitle, sku: item.sku, quantity: item.quantity, lineTotal: money(item.lineTotal) })),
      total: money(order.total),
      codAmount: money(order.codAmount),
      customerNote: order.customerNote,
      attemptCount: order.attemptCount,
      maxAttempts,
      callbackAt: order.callbackAt?.toISOString() ?? null,
      lockedUntil: lockedUntil.toISOString(),
      calls: order.verifications.map((call) => ({
        attemptNo: call.attemptNo,
        outcome: call.outcome,
        agentName: call.agent?.fullName ?? null,
        durationSec: call.durationSec,
        callbackAt: call.callbackAt?.toISOString() ?? null,
        note: call.note,
        at: call.createdAt.toISOString(),
      })),
      notes: order.notes.map((note) => ({ body: note.body, authorName: note.author?.fullName ?? null, at: note.createdAt.toISOString() })),
    };
  }
}
