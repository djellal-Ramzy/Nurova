import { Injectable } from '@nestjs/common';
import { OutboxHandler, PermanentOutboxError, type OutboxMessage, type OutboxMessageHandler } from '../outbox/outbox-handler.js';
import { AUTO_CONFIRMATION_TOPIC, AutoConfirmationService } from './auto-confirmation.service.js';

const orderIdOf = (message: OutboxMessage): string | undefined => {
  const { payload } = message;
  if (typeof payload === 'object' && payload !== null && !Array.isArray(payload) && typeof payload.orderId === 'string') return payload.orderId;
  return message.aggregateId || undefined;
};

/**
 * Runs the auto-confirmation policy for an order (after it is placed, and
 * again when its phone is verified). Replays are harmless: an order already
 * confirmed no longer qualifies.
 */
@Injectable()
@OutboxHandler(AUTO_CONFIRMATION_TOPIC)
export class AutoConfirmationHandler implements OutboxMessageHandler {
  constructor(private readonly policy: AutoConfirmationService) {}

  async handle(message: OutboxMessage): Promise<void> {
    const orderId = orderIdOf(message);
    if (!orderId) throw new PermanentOutboxError(`${AUTO_CONFIRMATION_TOPIC} without an order`);
    await this.policy.evaluate(orderId);
  }
}
