import { Module } from '@nestjs/common';
import { PricingService } from './pricing.service.js';

/** Shared pricing for the cart and checkout. Settings and shipping are global modules. */
@Module({
  providers: [PricingService],
  exports: [PricingService],
})
export class PricingModule {}
