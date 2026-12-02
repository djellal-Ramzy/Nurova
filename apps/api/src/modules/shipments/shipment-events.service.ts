import { Injectable } from '@nestjs/common';
import type { NormalizedShipmentStatus } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { OrderTransitionService, type TransitionResult } from '../orders/order-transition.service.js';
import { NEXT_SHIPMENT_STATUSES, ORDER_ACTION_FOR, TIMESTAMP_FOR } from './shipment-status.js';

type Tx = Prisma.TransactionClient;

export type ShipmentEventInput = {
  status: NormalizedShipmentStatus;
  occurredAt: Date;
  source: 'manual' | 'webhook' | 'poll';
  rawStatus?: string | null;
  description?: string | null;
  location?: string | null;
  /** start_return: why it comes back (RETURN_REASONS); the state machine's default otherwise. */
  reasonCode?: string | null;
  /** Who recorded it by hand, for the order history. */
  recordedBy?: string | null;
};

export type AppliedEvent = { recorded: boolean; order: TransitionResult | null };

/**
 * Applies one shipment event in the caller's transaction (spec §8.4): the
 * event row (unique per shipment, status and time, so a repeat is ignored),
 * the shipment's status and timestamps, then the order change it implies
 * through the state machine as the carrier. The state machine replays
 * skipped steps in order (stock committed once at T8) and ignores late or
 * backwards events.
 */
@Injectable()
export class ShipmentEventsService {
  constructor(private readonly transitions: OrderTransitionService) {}

  async apply(tx: Tx, shipment: { id: string; orderId: string }, event: ShipmentEventInput): Promise<AppliedEvent> {
    if (!(await this.record(tx, shipment.id, event))) return { recorded: false, order: null };

    const timestamp = TIMESTAMP_FOR[event.status];
    const ended = NEXT_SHIPMENT_STATUSES[event.status].length === 0;
    await tx.shipment.update({
      where: { id: shipment.id },
      data: {
        status: event.status,
        rawStatus: event.rawStatus ?? null,
        lastEventAt: event.occurredAt,
        ...(timestamp ? { [timestamp]: event.occurredAt } : {}),
        // Nothing more to ask the carrier about an ended shipment.
        ...(ended ? { nextPollAt: null } : {}),
      },
    });
    const action = ORDER_ACTION_FOR[event.status];
    if (!action) return { recorded: true, order: null };
    const order = await this.transitions.apply(
      {
        orderId: shipment.orderId,
        action,
        actor: { type: 'carrier' },
        ...(event.reasonCode ? { reasonCode: event.reasonCode } : {}),
        metadata: { shipmentId: shipment.id, source: event.source, ...(event.recordedBy ? { recordedBy: event.recordedBy } : {}) },
      },
      tx,
    );
    return { recorded: true, order };
  }

  /** History only (late, repeated or backwards events): false when this exact event is already there. */
  async record(tx: Tx, shipmentId: string, event: ShipmentEventInput): Promise<boolean> {
    const { count } = await tx.shipmentEvent.createMany({
      data: [
        {
          shipmentId,
          status: event.status,
          rawStatus: event.rawStatus ?? null,
          description: event.description ?? null,
          location: event.location ?? null,
          occurredAt: event.occurredAt,
          source: event.source,
        },
      ],
      skipDuplicates: true,
    });
    return count > 0;
  }
}
