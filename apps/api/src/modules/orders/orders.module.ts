import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module.js';
import { OrderTransitionService } from './order-transition.service.js';
import { TransitionEffects } from './transition-effects.js';

/** The order lifecycle. OrderTransitionService is the only writer of orders.status. */
@Module({
  imports: [InventoryModule],
  providers: [OrderTransitionService, TransitionEffects],
  exports: [OrderTransitionService],
})
export class OrdersModule {}
