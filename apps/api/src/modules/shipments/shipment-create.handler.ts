import { HttpException, Injectable, Logger } from '@nestjs/common';
import { OutboxHandler, PermanentOutboxError, type OutboxMessage, type OutboxMessageHandler } from '../outbox/outbox-handler.js';
import { SHIPMENT_CREATE_TOPIC, ShipmentsService } from './shipments.service.js';

const shipmentIdOf = (message: OutboxMessage): string | undefined => {
  const { payload } = message;
  if (typeof payload === 'object' && payload !== null && !Array.isArray(payload) && typeof payload.shipmentId === 'string') return payload.shipmentId;
  return message.aggregateId || undefined;
};

/** The provider answered "try again later": the outbox retries this message with back-off and the same reference. */
class TemporaryProviderError extends Error {
  constructor() {
    super('Provider temporarily unavailable');
    this.name = 'TemporaryProviderError';
  }
}

/**
 * Sends one shipment attempt to its provider (spec §8.5 step 2–3). Only a
 * temporary provider error asks the outbox to retry; every other outcome is
 * recorded on the shipment and the message is done. A connection that can
 * no longer be used (disabled, no adapter) is final: no retry.
 */
@Injectable()
@OutboxHandler(SHIPMENT_CREATE_TOPIC)
export class ShipmentCreateHandler implements OutboxMessageHandler {
  private readonly logger = new Logger(ShipmentCreateHandler.name);

  constructor(private readonly shipments: ShipmentsService) {}

  async handle(message: OutboxMessage): Promise<void> {
    const shipmentId = shipmentIdOf(message);
    if (!shipmentId) throw new PermanentOutboxError(`${SHIPMENT_CREATE_TOPIC} without a shipment`);
    try {
      if ((await this.shipments.send(shipmentId, message.attempt)) === 'retry') throw new TemporaryProviderError();
    } catch (error: unknown) {
      if (!(error instanceof HttpException)) throw error;
      this.logger.warn(`Shipment ${shipmentId} not sent: ${error.message}`);
      throw new PermanentOutboxError(error.message);
    }
  }
}
