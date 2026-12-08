import { Module } from '@nestjs/common';
import { RateLimitStorageModule } from '../../common/security/rate-limit-storage.module.js';
import { MediaModule } from '../media/media.module.js';
import { CampaignBannerService } from './campaign-banner.service.js';
import { CouponGuessLimiter } from './coupon-guess-limiter.js';
import { DiscountLookupService } from './discount-lookup.service.js';
import { DiscountsAdminController } from './discounts-admin.controller.js';
import { DiscountsAdminService } from './discounts-admin.service.js';

/** Discounts, coupon codes and seasonal campaigns: what pricing reads, and their back office. */
@Module({
  imports: [RateLimitStorageModule, MediaModule],
  controllers: [DiscountsAdminController],
  providers: [DiscountLookupService, CouponGuessLimiter, DiscountsAdminService, CampaignBannerService],
  exports: [DiscountLookupService, CouponGuessLimiter],
})
export class DiscountsModule {}
