import { Module } from '@nestjs/common';
import { CartModule } from '../cart/cart.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { MediaModule } from '../media/media.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { RiskModule } from '../risk/risk.module.js';
import { OrderCreationService } from './order-creation.service.js';
import { OrderTransitionService } from './order-transition.service.js';
import { TransitionEffects } from './transition-effects.js';

/**
 * The order lifecycle. OrderCreationService is the only creator of orders,
 * OrderTransitionService the only writer of orders.status.
 */
@Module({
  imports: [InventoryModule, CartModule, PricingModule, RiskModule, MediaModule],
  providers: [OrderCreationService, OrderTransitionService, TransitionEffects],
  exports: [OrderCreationService, OrderTransitionService],
})
export class OrdersModule {}
