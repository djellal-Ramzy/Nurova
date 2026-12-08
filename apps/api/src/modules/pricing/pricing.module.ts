import { Module } from '@nestjs/common';
import { DiscountsModule } from '../discounts/discounts.module.js';
import { PricingService } from './pricing.service.js';

/** Shared pricing for the cart and checkout. Settings and shipping are global modules. */
@Module({
  imports: [DiscountsModule],
  providers: [PricingService],
  exports: [PricingService],
})
export class PricingModule {}
