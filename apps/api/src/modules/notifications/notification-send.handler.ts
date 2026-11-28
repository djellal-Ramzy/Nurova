import { Injectable } from '@nestjs/common';
import { OutboxHandler, PermanentOutboxError, type OutboxMessage, type OutboxMessageHandler } from '../outbox/outbox-handler.js';
import { NOTIFICATION_TOPIC, NotificationService } from './notification.service.js';

/** Messages enqueued by order creation before C4 carried no event: they mean order.placed. */
const DEFAULT_EVENT = 'order.placed';

const fieldOf = (payload: unknown, key: string): string | undefined => {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return undefined;
  const value: unknown = (payload as Record<string, unknown>)[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
};

/** Delivers `notification.send` outbox messages; replays are harmless (each channel row has a dedup key). */
@Injectable()
@OutboxHandler(NOTIFICATION_TOPIC)
export class NotificationSendHandler implements OutboxMessageHandler {
  constructor(private readonly notifications: NotificationService) {}

  async handle(message: OutboxMessage): Promise<void> {
    const orderId = fieldOf(message.payload, 'orderId') ?? message.aggregateId;
    if (!orderId) throw new PermanentOutboxError('notification.send without an order');
    await this.notifications.deliver({ orderId, event: fieldOf(message.payload, 'event') ?? DEFAULT_EVENT, occurrence: fieldOf(message.payload, 'occurrence') });
  }
}
