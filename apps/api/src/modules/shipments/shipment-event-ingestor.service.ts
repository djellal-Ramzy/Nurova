import { Injectable } from '@nestjs/common';
import type { NormalizedShipmentStatus } from '@nuvora/contracts';
import { PrismaService } from '../../database/prisma.service.js';
import { redact } from '../integrations/redact.js';
import { AdminAlertsService } from '../notifications/admin-alerts.service.js';
import type { NormalizedShipmentEvent } from '../shipping/core/provider-adapter.js';
import { ShipmentEventsService } from './shipment-events.service.js';
import { canMoveTo } from './shipment-status.js';

const TRANSACTION_TIMEOUT_MS = 15_000;
const MAX_TEXT_LENGTH = 500;

export type CarrierEventSource = 'webhook' | 'poll';

export type IngestSummary = {
  /** Moved the shipment (and the order when the status asks for it). */
  applied: number;
  /** Kept in the history only: late, backwards or not a move from the current status. */
  historyOnly: number;
  /** Already recorded (same shipment, status and time). */
  duplicates: number;
  /** No shipment of this connection has that tracking number. */
  unmatched: number;
  /** Raw statuses the adapter's mapping does not know (kept raw, staff alerted). */
  unknownStatuses: string[];
};

type KnownEvent = NormalizedShipmentEvent & { status: NormalizedShipmentStatus };

/** Text from a carrier may quote the customer: phone numbers masked, length capped. */
const cleanText = (value: string | null): string | null => (value === null ? null : String(redact(value)).slice(0, MAX_TEXT_LENGTH));

/**
 * The one way carrier tracking reaches shipments and orders (spec §8.9,
 * §8.4): events from a webhook or a poll, oldest first, each in its own
 * transaction under the shipment's row lock. An event that moves the
 * shipment forward is applied through ShipmentEventsService (the state
 * machine replays skipped order steps, stock committed once at T8); any
 * other is only kept in the history, so nothing ever goes backwards. The
 * event's unique key makes webhook + poll + redelivery overlap harmless.
 */
@Injectable()
export class ShipmentEventIngestor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: ShipmentEventsService,
    private readonly alerts: AdminAlertsService,
  ) {}

  async ingest(connectionId: string, events: readonly NormalizedShipmentEvent[], source: CarrierEventSource): Promise<IngestSummary> {
    const summary: IngestSummary = { applied: 0, historyOnly: 0, duplicates: 0, unmatched: 0, unknownStatuses: [] };
    const ordered = [...events].sort((left, right) => left.occurredAt.getTime() - right.occurredAt.getTime());
    await ordered.reduce(async (previous, event) => {
      await previous;
      if (event.status === null) {
        summary.unknownStatuses.push(event.rawStatus);
        return;
      }
      const outcome = await this.ingestOne(connectionId, { ...event, status: event.status }, source);
      summary[outcome] += 1;
    }, Promise.resolve());
    if (summary.unknownStatuses.length > 0) await this.alertUnknown(connectionId, summary.unknownStatuses);
    return summary;
  }

  private async ingestOne(connectionId: string, event: KnownEvent, source: CarrierEventSource): Promise<'applied' | 'historyOnly' | 'duplicates' | 'unmatched'> {
    const shipment = await this.prisma.shipment.findFirst({ where: { accountId: connectionId, trackingNumber: event.trackingNumber, createdVia: 'api' }, select: { id: true } });
    if (!shipment) return 'unmatched';
    const input = { status: event.status, occurredAt: event.occurredAt, source, rawStatus: event.rawStatus, description: cleanText(event.description), location: cleanText(event.location), reasonCode: event.reasonCode };
    return this.prisma.$transaction(
      async (tx) => {
        const [locked] = await tx.$queryRaw<{ id: string; order_id: string; status: string }[]>`
          SELECT id, order_id, status FROM shipments WHERE id = ${shipment.id}::uuid FOR UPDATE`;
        if (!locked) return 'unmatched';
        if (canMoveTo(locked.status, event.status)) {
          const { recorded } = await this.events.apply(tx, { id: locked.id, orderId: locked.order_id }, input);
          return recorded ? 'applied' : 'duplicates';
        }
        return (await this.events.record(tx, locked.id, input)) ? 'historyOnly' : 'duplicates';
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
  }

  private async alertUnknown(connectionId: string, rawStatuses: readonly string[]): Promise<void> {
    const distinct = [...new Set(rawStatuses)].join(', ').slice(0, MAX_TEXT_LENGTH);
    await this.alerts.raise({
      type: 'delivery_api_failure',
      severity: 'warning',
      title: 'Carrier status not recognised',
      body: `Statuses kept as received, nothing changed: ${distinct}. The provider's adapter needs these statuses mapped.`,
      entityType: 'shipping_connection',
      entityId: connectionId,
    });
  }
}
