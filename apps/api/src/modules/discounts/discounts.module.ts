import { Module } from '@nestjs/common';
import { RateLimitStorageModule } from '../../common/security/rate-limit-storage.module.js';
import { CouponGuessLimiter } from './coupon-guess-limiter.js';
import { DiscountLookupService } from './discount-lookup.service.js';

/** Discounts, coupon codes and seasonal campaigns: what pricing reads. */
@Module({
  imports: [RateLimitStorageModule],
  providers: [DiscountLookupService, CouponGuessLimiter],
  exports: [DiscountLookupService, CouponGuessLimiter],
})
export class DiscountsModule {}
