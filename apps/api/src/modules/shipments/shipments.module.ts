import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module.js';
import { ManualShipmentsService } from './manual-shipments.service.js';
import { ShipmentCreateHandler } from './shipment-create.handler.js';
import { ShipmentEventsService } from './shipment-events.service.js';
import { ShipmentsController } from './shipments.controller.js';
import { ShipmentsService } from './shipments.service.js';

/**
 * Shipments at a provider through its adapter (task E1): request with safe
 * retries, unknown outcomes, labels, cancellation; manual shipments and
 * their status updates (task E2). Order statuses move only
 * through OrderTransitionService (T5, T7).
 */
@Module({
  imports: [OrdersModule],
  controllers: [ShipmentsController],
  providers: [ShipmentsService, ShipmentCreateHandler, ShipmentEventsService, ManualShipmentsService],
  exports: [ShipmentsService, ShipmentEventsService, ManualShipmentsService],
})
export class ShipmentsModule {}
