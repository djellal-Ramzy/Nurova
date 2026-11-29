import { Injectable } from '@nestjs/common';
import type { NormalizedShipmentStatus } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { OrderTransitionService, type TransitionResult } from '../orders/order-transition.service.js';
import { ORDER_ACTION_FOR, TIMESTAMP_FOR } from './shipment-status.js';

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
    const { count } = await tx.shipmentEvent.createMany({
      data: [
        {
          shipmentId: shipment.id,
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
    if (count === 0) return { recorded: false, order: null };

    const timestamp = TIMESTAMP_FOR[event.status];
    await tx.shipment.update({
      where: { id: shipment.id },
      data: { status: event.status, rawStatus: event.rawStatus ?? null, lastEventAt: event.occurredAt, ...(timestamp ? { [timestamp]: event.occurredAt } : {}) },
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
}
