import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { OutboxHandler, PermanentOutboxError, type OutboxMessage, type OutboxMessageHandler } from '../outbox/outbox-handler.js';
import { ShipmentEventIngestor, type IngestSummary } from './shipment-event-ingestor.service.js';
import { SHIPPING_WEBHOOK_TOPIC, type StoredWebhookPayload } from './shipping-webhooks.service.js';

// Digits only (a bigint id). Accepts "42"; rejects "", "4a" and "-1".
// https://regex101.com/?flavor=javascript&regex=%5E%5Cd%2B%24&testString=42
const BIGINT_ID = /^\d+$/;

const webhookEventIdOf = (message: OutboxMessage): bigint => {
  const { payload } = message;
  const id = typeof payload === 'object' && payload !== null && !Array.isArray(payload) && typeof payload.webhookEventId === 'string' ? payload.webhookEventId : '';
  if (!BIGINT_ID.test(id)) throw new PermanentOutboxError(`${SHIPPING_WEBHOOK_TOPIC} without a webhook event`);
  return BigInt(id);
};

/** What staff see on the stored webhook when part of it could not be used. */
const notesOf = (summary: IngestSummary): string | null => {
  const notes = [
    summary.unmatched > 0 ? `${summary.unmatched} unknown tracking number(s)` : null,
    summary.unknownStatuses.length > 0 ? `unknown status: ${summary.unknownStatuses.join(', ')}` : null,
  ].filter((note): note is string => note !== null);
  return notes.length > 0 ? notes.join('; ') : null;
};

/**
 * Applies one stored webhook (spec §8.9, asynchronous). Replays are
 * harmless: only a `received` row is processed and each event is unique per
 * shipment, status and time. A failure throws, and the outbox retries.
 */
@Injectable()
@OutboxHandler(SHIPPING_WEBHOOK_TOPIC)
export class ShippingWebhookHandler implements OutboxMessageHandler {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ingestor: ShipmentEventIngestor,
  ) {}

  async handle(message: OutboxMessage): Promise<void> {
    const id = webhookEventIdOf(message);
    const stored = await this.prisma.webhookEvent.findUnique({ where: { id } });
    if (!stored || stored.status !== 'received') return;
    if (!stored.accountId) {
      await this.prisma.webhookEvent.update({ where: { id }, data: { status: 'failed', error: 'connection_removed', processedAt: new Date() } });
      return;
    }
    const { events } = stored.payload as unknown as StoredWebhookPayload;
    const summary = await this.ingestor.ingest(stored.accountId, events.map((event) => ({ ...event, occurredAt: new Date(event.occurredAt) })), 'webhook');
    await this.prisma.webhookEvent.update({ where: { id }, data: { status: 'processed', processedAt: new Date(), error: notesOf(summary) } });
  }
}
