import { Module } from '@nestjs/common';
import { AttributionModule } from '../attribution/attribution.module.js';
import { CartModule } from '../cart/cart.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { MediaModule } from '../media/media.module.js';
import { DiscountsModule } from '../discounts/discounts.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { RiskModule } from '../risk/risk.module.js';
import { OrderAccessController } from './order-access.controller.js';
import { OrderEditService } from './order-edit.service.js';
import { OrderAccessService } from './order-access.service.js';
import { OrderCreationService } from './order-creation.service.js';
import { OrderTrackingController } from './order-tracking.controller.js';
import { OrderTrackingService } from './order-tracking.service.js';
import { OrderTransitionService } from './order-transition.service.js';
import { TransitionEffects } from './transition-effects.js';
import { OrdersAdminController } from './orders-admin.controller.js';
import { OrdersAdminService } from './orders-admin.service.js';

/**
 * The order lifecycle. OrderCreationService is the only creator of orders,
 * OrderTransitionService the only writer of orders.status. OrderAccessService
 * is the customer side (guest token or account): read and cancel;
 * OrderTrackingService the public lookup by number and phone;
 * OrdersAdminService and OrderEditService the back office (list, detail,
 * export, edits).
 */
@Module({
  imports: [InventoryModule, CartModule, PricingModule, RiskModule, MediaModule, AttributionModule, DiscountsModule],
  controllers: [OrderAccessController, OrderTrackingController, OrdersAdminController],
  providers: [OrderCreationService, OrderTransitionService, TransitionEffects, OrderAccessService, OrderTrackingService, OrdersAdminService, OrderEditService],
  exports: [OrderCreationService, OrderTransitionService, OrderAccessService, OrdersAdminService],
})
export class OrdersModule {}
