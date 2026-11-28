import { Module } from '@nestjs/common';
import { CartModule } from '../cart/cart.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { MediaModule } from '../media/media.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { RiskModule } from '../risk/risk.module.js';
import { OrderAccessController } from './order-access.controller.js';
import { OrderAccessService } from './order-access.service.js';
import { OrderCreationService } from './order-creation.service.js';
import { OrderTrackingController } from './order-tracking.controller.js';
import { OrderTrackingService } from './order-tracking.service.js';
import { OrderTransitionService } from './order-transition.service.js';
import { TransitionEffects } from './transition-effects.js';

/**
 * The order lifecycle. OrderCreationService is the only creator of orders,
 * OrderTransitionService the only writer of orders.status. OrderAccessService
 * is the customer side (guest token or account): read and cancel;
 * OrderTrackingService the public lookup by number and phone.
 */
@Module({
  imports: [InventoryModule, CartModule, PricingModule, RiskModule, MediaModule],
  controllers: [OrderAccessController, OrderTrackingController],
  providers: [OrderCreationService, OrderTransitionService, TransitionEffects, OrderAccessService, OrderTrackingService],
  exports: [OrderCreationService, OrderTransitionService, OrderAccessService],
})
export class OrdersModule {}
