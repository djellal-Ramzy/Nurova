import { HttpException, Injectable, Logger } from '@nestjs/common';
import { OutboxHandler, PermanentOutboxError, type OutboxMessage, type OutboxMessageHandler } from '../outbox/outbox-handler.js';
import { PhoneVerificationService } from './phone-verification.service.js';

export const PHONE_VERIFICATION_TOPIC = 'phone_verification.start';

const orderIdOf = (message: OutboxMessage): string | undefined => {
  const { payload } = message;
  if (typeof payload === 'object' && payload !== null && !Array.isArray(payload) && typeof payload.orderId === 'string') return payload.orderId;
  return message.aggregateId || undefined;
};

/**
 * Sends the first code of an order placed in `required_for_risk` mode (spec
 * §11, step 4). A replay never sends a second code: once the order has a
 * challenge, the customer asks for new ones from the order page. A refusal
 * (mode switched off, no provider ready, order already confirmed, limits) is
 * final and not retried.
 */
@Injectable()
@OutboxHandler(PHONE_VERIFICATION_TOPIC)
export class PhoneVerificationStartHandler implements OutboxMessageHandler {
  private readonly logger = new Logger(PhoneVerificationStartHandler.name);

  constructor(private readonly verification: PhoneVerificationService) {}

  async handle(message: OutboxMessage): Promise<void> {
    const orderId = orderIdOf(message);
    if (!orderId) throw new PermanentOutboxError(`${PHONE_VERIFICATION_TOPIC} without an order`);
    if (await this.verification.hasChallenge(orderId)) return;
    try {
      await this.verification.start(orderId, { type: 'system' });
    } catch (error: unknown) {
      if (!(error instanceof HttpException)) throw error;
      this.logger.warn(`No phone code for order ${orderId}: ${error.message}`);
    }
  }
}
