import { Module } from '@nestjs/common';
import { CustomerAuthModule } from '../customer-auth/customer-auth.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { MediaModule } from '../media/media.module.js';
import { CartController } from './cart.controller.js';
import { CartCookies } from './cart-cookies.js';
import { CartViewService } from './cart-view.service.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { CartService } from './cart.service.js';

/** The storefront cart, separate from the catalogue APIs; reads stock through InventoryService. */
@Module({
  imports: [InventoryModule, MediaModule, CustomerAuthModule, PricingModule],
  controllers: [CartController],
  providers: [CartService, CartViewService, CartCookies],
  exports: [CartService, CartViewService, CartCookies],
})
export class CartModule {}
