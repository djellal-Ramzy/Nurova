import { createHash, timingSafeEqual } from 'node:crypto';
import { BadRequestException, GoneException, HttpStatus, Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@nuvora/database';
import { PrismaService } from '../../database/prisma.service.js';
import { redact } from '../integrations/redact.js';
import { AdminAlertsService } from '../notifications/admin-alerts.service.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { ConnectionContextFactory, type ConnectionRow } from '../shipping/connections/connection-context.factory.js';
import type { NormalizedShipmentEvent, ProviderResult, RawWebhookRequest, WebhookOutcome } from '../shipping/core/provider-adapter.js';

export const SHIPPING_WEBHOOK_TOPIC = 'shipping.webhook.process';

const UNIQUE_VIOLATION = 'P2002';
const MS_PER_SECOND = 1000;
/** One alert per connection per hour for refused calls: a burst of forged calls is one problem, not hundreds. */
const ALERT_QUIET_MS = 3_600_000;
const MAX_ERROR_LENGTH = 500;
/** A refused call is anyone's data: only this much of its body is kept (enough to diagnose a wrong secret). */
const REFUSED_BODY_MAX_BYTES = 16_384;
const REFUSED_ALERT_TITLE = 'Carrier webhook refused';
const UNUSABLE_STATUSES: ReadonlySet<string> = new Set(['disabled', 'disconnected']);
const RECEIVED: WebhookReply = { status: HttpStatus.OK, body: { received: true } };

export type WebhookReply = { status: number; body: unknown };

type Refusal = 'invalid_token' | 'invalid_signature' | 'outside_replay_window' | 'invalid_payload';

/** Stored events (dates as ISO text) and back. */
export type StoredWebhookEvent = Omit<NormalizedShipmentEvent, 'occurredAt'> & { occurredAt: string };
export type StoredWebhookPayload = { events: StoredWebhookEvent[]; body: unknown };

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

/** Constant-time comparison of a URL token with the stored hash. */
const matchesHash = (token: string, storedHash: string | null): boolean => {
  if (!storedHash) return false;
  const given = Buffer.from(sha256(token), 'hex');
  const expected = Buffer.from(storedHash, 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
};

/** The body as JSON when it is JSON (redacted before storing), else only its size. */
const bodyOf = (raw: Buffer): unknown => {
  try {
    return JSON.parse(raw.toString('utf8')) as unknown;
  } catch {
    return { unparsedBytes: raw.length };
  }
};

const withinWindow = (outcome: WebhookOutcome, windowSeconds: number, now: Date): boolean =>
  !outcome.sentAt || Math.abs(now.getTime() - outcome.sentAt.getTime()) <= windowSeconds * MS_PER_SECOND;

/**
 * Carrier webhooks (spec §8.9). Each connection has its own URL. The
 * adapter verifies the call as its provider documents (signature,
 * handshake); providers without signatures get a random token in our URL
 * (hash stored on the connection). Accepted calls are stored in
 * webhook_events (dedup by the provider's event id) together with an outbox
 * message in one transaction, and answered at once; the events are applied
 * later by the outbox (ShipmentEventIngestor). Refused calls are stored,
 * never processed, and raise an alert.
 */
@Injectable()
export class ShippingWebhooksService {
  private readonly logger = new Logger(ShippingWebhooksService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly connections: ConnectionContextFactory,
    private readonly outbox: OutboxService,
    private readonly alerts: AdminAlertsService,
  ) {}

  async receive(connectionId: string, token: string | null, request: RawWebhookRequest): Promise<WebhookReply> {
    const connection = await this.prisma.deliveryProviderAccount.findUnique({ where: { id: connectionId }, include: { provider: true } });
    if (!connection || connection.connectionMode !== 'api') throw new NotFoundException({ message: 'Unknown webhook endpoint', code: 'webhook_not_found' });
    if (UNUSABLE_STATUSES.has(connection.status)) throw new GoneException({ message: `This connection is ${connection.status}`, code: 'connection_unavailable' });
    const { adapter, context } = await this.connections.forCall(connection.id);
    const capabilities = adapter.getCapabilities();
    const { webhooks } = capabilities;
    if (!webhooks || !capabilities.operations.handleWebhook) throw new NotFoundException({ message: 'This provider does not send webhooks', code: 'webhooks_unsupported' });

    if (webhooks.signature === 'none' && (token === null || !matchesHash(token, connection.webhookTokenHash))) return this.refuse(connection, request, 'invalid_token');

    const result = await this.verify(() => adapter.handleWebhook(context, request));
    if (!result.ok) return this.refuse(connection, request, 'invalid_payload', result.error.message);
    const outcome = result.value;
    if (outcome.handshakeResponse) return { status: outcome.handshakeResponse.status, body: outcome.handshakeResponse.body };
    if (!outcome.signatureValid) return this.refuse(connection, request, 'invalid_signature');
    if (webhooks.replayWindowSeconds !== null && !withinWindow(outcome, webhooks.replayWindowSeconds, context.now())) return this.refuse(connection, request, 'outside_replay_window');

    return this.accept(connection, request, outcome);
  }

  private async accept(connection: ConnectionRow, request: RawWebhookRequest, outcome: WebhookOutcome): Promise<WebhookReply> {
    const payload: StoredWebhookPayload = { events: outcome.events.map((event) => ({ ...event, occurredAt: event.occurredAt.toISOString() })), body: redact(bodyOf(request.rawBody)) };
    try {
      await this.prisma.$transaction(async (tx) => {
        const stored = await tx.webhookEvent.create({
          data: {
            source: connection.provider.code,
            providerId: connection.providerId,
            accountId: connection.id,
            externalId: outcome.externalEventId,
            signatureOk: true,
            headers: redact(request.headers) as Prisma.InputJsonValue,
            payload: payload as unknown as Prisma.InputJsonValue,
            status: 'received',
          },
          select: { id: true },
        });
        const id = stored.id.toString();
        // outbox aggregate ids are UUIDs: the connection, with the (bigint) webhook row in the payload.
        await this.outbox.enqueue(tx, { topic: SHIPPING_WEBHOOK_TOPIC, aggregateType: 'shipping_connection', aggregateId: connection.id, payload: { webhookEventId: id }, dedupKey: `${SHIPPING_WEBHOOK_TOPIC}:${id}` });
      });
    } catch (error: unknown) {
      // The provider sent this event before (redelivery): already stored and queued.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === UNIQUE_VIOLATION) return RECEIVED;
      throw error;
    }
    return RECEIVED;
  }

  /** Stored for investigation, never processed; staff alerted (at most once an hour per connection). */
  private async refuse(connection: ConnectionRow, request: RawWebhookRequest, code: Refusal, detail?: string): Promise<never> {
    await this.prisma.webhookEvent.create({
      data: {
        source: connection.provider.code,
        providerId: connection.providerId,
        accountId: connection.id,
        externalId: null,
        signatureOk: false,
        headers: redact(request.headers) as Prisma.InputJsonValue,
        payload: { body: request.rawBody.length > REFUSED_BODY_MAX_BYTES ? { unparsedBytes: request.rawBody.length } : redact(bodyOf(request.rawBody)) } as Prisma.InputJsonValue,
        status: 'ignored',
        error: code,
      },
    });
    const recent = await this.prisma.adminNotification.count({
      where: { type: 'delivery_api_failure', entityId: connection.id, title: REFUSED_ALERT_TITLE, createdAt: { gt: new Date(Date.now() - ALERT_QUIET_MS) } },
    });
    if (recent === 0) {
      const reason = detail ? `${code}: ${detail.slice(0, MAX_ERROR_LENGTH)}` : code;
      await this.alerts.raise({
        type: 'delivery_api_failure',
        severity: 'warning',
        title: REFUSED_ALERT_TITLE,
        body: `A call to the webhook of "${connection.label}" was refused (${reason}). Check the webhook secret or URL at the provider.`,
        entityType: 'shipping_connection',
        entityId: connection.id,
      });
    }
    if (code === 'invalid_payload') throw new BadRequestException({ message: 'The webhook could not be read', code });
    throw new UnauthorizedException({ message: 'The webhook could not be verified', code });
  }

  /** An adapter that throws on a malformed call is a refused call, not a server error. */
  private async verify(run: () => Promise<ProviderResult<WebhookOutcome>>): Promise<ProviderResult<WebhookOutcome>> {
    try {
      return await run();
    } catch (error: unknown) {
      this.logger.warn(`Webhook not readable: ${error instanceof Error ? error.message : String(error)}`);
      return { ok: false, error: { kind: 'validation', message: 'Malformed webhook' } };
    }
  }
}
