import { HttpException, Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ValidatedEnvironment } from '../../config/env.config.js';
import { PrismaService } from '../../database/prisma.service.js';
import { ConnectionContextFactory, type ConnectionCall } from '../shipping/connections/connection-context.factory.js';
import type { NormalizedShipmentEvent, ProviderResult } from '../shipping/core/provider-adapter.js';
import { ShipmentEventIngestor } from './shipment-event-ingestor.service.js';
import { TRACKED_SHIPMENT_STATUSES } from './shipment-status.js';

const MS_PER_SECOND = 1000;
/** Shipments claimed per round; the next round takes the rest. */
const BATCH_SIZE = 200;
/** A claimed shipment is not claimed again for this long, should a round die half-way. */
const CLAIM_LEASE_MS = 600_000;
/** A connection that cannot be called now (no adapter, credentials): asked again later. */
const UNAVAILABLE_RETRY_MS = 3_600_000;

export type PollResult = { polled: number; connections: number };

type Claimed = { id: string; account_id: string; tracking_number: string; external_id: string | null };

/**
 * Tracking by polling (spec §8.9) for registered, not yet ended API
 * shipments whose provider documents tracking. Each shipment says when it
 * may be asked about next (`next_poll_at`, set from the provider's
 * documented interval; its documented rate limit is applied by the HTTP
 * client). Shipments are claimed with SKIP LOCKED and a lease, so several
 * instances never ask about the same parcels at once. Results go through
 * ShipmentEventIngestor, like webhooks. Runs every
 * SHIPMENT_TRACKING_INTERVAL_SECONDS (0 disables the schedule).
 */
@Injectable()
export class ShipmentTrackingPoller implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(ShipmentTrackingPoller.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly connections: ConnectionContextFactory,
    private readonly ingestor: ShipmentEventIngestor,
    private readonly config: ConfigService<ValidatedEnvironment, true>,
  ) {}

  onApplicationBootstrap(): void {
    const seconds = this.config.get('SHIPMENT_TRACKING_INTERVAL_SECONDS', { infer: true });
    if (!seconds) return;
    this.timer = setInterval(() => void this.runScheduled(), seconds * MS_PER_SECOND);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  async runDue(now: Date): Promise<PollResult> {
    const claimed = await this.claim(now);
    const byConnection = claimed.reduce((groups, row) => groups.set(row.account_id, [...(groups.get(row.account_id) ?? []), row]), new Map<string, Claimed[]>());
    await [...byConnection].reduce(async (previous, [connectionId, rows]) => {
      await previous;
      await this.pollConnection(connectionId, rows, now);
    }, Promise.resolve());
    return { polled: claimed.length, connections: byConnection.size };
  }

  private async claim(now: Date): Promise<Claimed[]> {
    const lease = new Date(now.getTime() + CLAIM_LEASE_MS);
    return this.prisma.$queryRaw<Claimed[]>`
      UPDATE shipments SET next_poll_at = ${lease}
      WHERE id IN (
        SELECT s.id FROM shipments s
        JOIN delivery_provider_accounts a ON a.id = s.account_id
        WHERE s.next_poll_at <= ${now}
          AND s.created_via = 'api'
          AND s.tracking_number IS NOT NULL
          AND s.status = ANY(${TRACKED_SHIPMENT_STATUSES}::text[])
          AND a.connection_mode = 'api'
          AND a.status NOT IN ('disabled', 'disconnected')
        ORDER BY s.next_poll_at
        LIMIT ${BATCH_SIZE}
        FOR UPDATE OF s SKIP LOCKED
      )
      RETURNING id, account_id, tracking_number, external_id`;
  }

  private async pollConnection(connectionId: string, rows: readonly Claimed[], now: Date): Promise<void> {
    const ids = rows.map((row) => row.id);
    const call = await this.callFor(connectionId);
    if (!call) {
      await this.reschedule(ids, new Date(now.getTime() + UNAVAILABLE_RETRY_MS));
      return;
    }
    const { adapter, context } = call;
    const capabilities = adapter.getCapabilities();
    if (!capabilities.operations.trackShipment || !capabilities.tracking) {
      // The provider offers no tracking API: webhooks or staff only.
      await this.prisma.shipment.updateMany({ where: { id: { in: ids } }, data: { nextPollAt: null } });
      return;
    }
    const intervalMs = capabilities.tracking.pollIntervalSeconds * MS_PER_SECOND;
    const result = await this.track(() => adapter.trackShipment(context, rows.map((row) => ({ externalId: row.external_id, trackingNumber: row.tracking_number }))));
    if (!result.ok) {
      this.logger.warn(`Tracking poll for connection ${connectionId} failed: ${result.error.kind}`);
      const waitMs = Math.max(intervalMs, (result.error.retryAfterSeconds ?? 0) * MS_PER_SECOND);
      await this.reschedule(ids, new Date(now.getTime() + waitMs));
      return;
    }
    await this.reschedule(ids, new Date(now.getTime() + intervalMs));
    // Ended shipments clear their own next_poll_at while the events are applied.
    await this.ingestor.ingest(connectionId, result.value, 'poll');
  }

  /** Null when the connection cannot be called now (no adapter any more, credentials gone). */
  private async callFor(connectionId: string): Promise<ConnectionCall | null> {
    try {
      return await this.connections.forCall(connectionId);
    } catch (error: unknown) {
      if (error instanceof HttpException) return null;
      throw error;
    }
  }

  /** Only shipments still followed get a next poll. */
  private async reschedule(ids: readonly string[], at: Date): Promise<void> {
    await this.prisma.shipment.updateMany({ where: { id: { in: [...ids] }, status: { in: TRACKED_SHIPMENT_STATUSES } }, data: { nextPollAt: at } });
  }

  private async track(run: () => Promise<ProviderResult<readonly NormalizedShipmentEvent[]>>): Promise<ProviderResult<readonly NormalizedShipmentEvent[]>> {
    try {
      return await run();
    } catch (error: unknown) {
      this.logger.warn(`Tracking call failed: ${error instanceof Error ? error.message : String(error)}`);
      return { ok: false, error: { kind: 'temporary', message: 'The provider did not answer' } };
    }
  }

  private async runScheduled(): Promise<void> {
    try {
      await this.runDue(new Date());
    } catch (error: unknown) {
      this.logger.error('Tracking poll failed', error instanceof Error ? error.stack : String(error));
    }
  }
}
