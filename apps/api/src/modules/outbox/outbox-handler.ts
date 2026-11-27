import { DiscoveryService } from '@nestjs/core';
import type { Prisma } from '@nuvora/database';

/** One outbox row as a handler receives it. */
export type OutboxMessage = {
  /** outbox_messages.id (bigint) as a string. */
  id: string;
  topic: string;
  aggregateType: string;
  aggregateId: string;
  payload: Prisma.JsonValue;
  /** 1 on the first run; also counts runs cut short by a crashed worker. */
  attempt: number;
};

/**
 * Runs the side effect of one message. Delivery is **at least once**: a
 * handler can see the same message again (crash after the effect, lease
 * expiry), so it must be idempotent — use the message id or the aggregate as
 * the idempotency key towards external systems. Throwing retries with
 * back-off; throwing PermanentOutboxError gives up at once.
 */
export interface OutboxMessageHandler {
  handle(message: OutboxMessage): Promise<void>;
}

/** The effect can never succeed (rejected request, missing data): no retry. */
export class PermanentOutboxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PermanentOutboxError';
  }
}

/**
 * Marks a provider as the handler of one topic:
 *
 *   @Injectable() @OutboxHandler('shipment.create')
 *   export class CreateShipmentHandler implements OutboxMessageHandler { … }
 *
 * The worker finds every decorated provider at start-up.
 */
export const OutboxHandler = DiscoveryService.createDecorator<string>();
