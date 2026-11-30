import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module.js';
import { ManualShipmentsService } from './manual-shipments.service.js';
import { ShipmentCreateHandler } from './shipment-create.handler.js';
import { ShipmentEventIngestor } from './shipment-event-ingestor.service.js';
import { ShipmentTrackingPoller } from './shipment-tracking-poller.service.js';
import { ShippingWebhookHandler } from './shipping-webhook.handler.js';
import { ShippingWebhooksController } from './shipping-webhooks.controller.js';
import { ShippingWebhooksService } from './shipping-webhooks.service.js';
import { ShipmentEventsService } from './shipment-events.service.js';
import { ShipmentsController } from './shipments.controller.js';
import { ShipmentsService } from './shipments.service.js';

/**
 * Shipments at a provider through its adapter (task E1): request with safe
 * retries, unknown outcomes, labels, cancellation; manual shipments and
 * their status updates (task E2); carrier tracking by webhooks and polling
 * (task E3). Order statuses move only
 * through OrderTransitionService (T5, T7).
 */
@Module({
  imports: [OrdersModule],
  controllers: [ShipmentsController, ShippingWebhooksController],
  providers: [ShipmentsService, ShipmentCreateHandler, ShipmentEventsService, ManualShipmentsService, ShipmentEventIngestor, ShippingWebhooksService, ShippingWebhookHandler, ShipmentTrackingPoller],
  exports: [ShipmentsService, ShipmentEventsService, ManualShipmentsService],
})
export class ShipmentsModule {}
