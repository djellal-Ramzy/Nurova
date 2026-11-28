import { Module } from '@nestjs/common';
import { CartModule } from '../cart/cart.module.js';
import { CustomerAuthModule } from '../customer-auth/customer-auth.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { CheckoutController } from './checkout.controller.js';
import { CheckoutService } from './checkout.service.js';
import { QuoteTokens } from './quote-tokens.js';

/** Quote and place-order endpoints over OrderCreationService (task B4). */
@Module({
  imports: [CartModule, CustomerAuthModule, OrdersModule, PricingModule],
  controllers: [CheckoutController],
  providers: [CheckoutService, QuoteTokens],
})
export class CheckoutModule {}
