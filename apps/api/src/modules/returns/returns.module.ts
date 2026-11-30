import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { ReturnsController } from './returns.controller.js';
import { ReturnsService } from './returns.service.js';

/**
 * Returns with inspection and approval (task F1, spec §11): the order moves
 * through OrderTransitionService (T14/T15), stock only through
 * InventoryService and only at approval.
 */
@Module({
  imports: [OrdersModule, InventoryModule],
  controllers: [ReturnsController],
  providers: [ReturnsService],
})
export class ReturnsModule {}
