import { Module } from '@nestjs/common';
import { CartModule } from '../cart/cart.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { MediaModule } from '../media/media.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { RiskModule } from '../risk/risk.module.js';
import { OrderAccessController } from './order-access.controller.js';
import { OrderAccessService } from './order-access.service.js';
import { OrderCreationService } from './order-creation.service.js';
import { OrderTransitionService } from './order-transition.service.js';
import { TransitionEffects } from './transition-effects.js';

/**
 * The order lifecycle. OrderCreationService is the only creator of orders,
 * OrderTransitionService the only writer of orders.status. OrderAccessService
 * is the customer side (guest token or account): read and cancel.
 */
@Module({
  imports: [InventoryModule, CartModule, PricingModule, RiskModule, MediaModule],
  controllers: [OrderAccessController],
  providers: [OrderCreationService, OrderTransitionService, TransitionEffects, OrderAccessService],
  exports: [OrderCreationService, OrderTransitionService, OrderAccessService],
})
export class OrdersModule {}
