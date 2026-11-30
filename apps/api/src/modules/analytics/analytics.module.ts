import { Module } from '@nestjs/common';
import { AnalyticsController } from './analytics.controller.js';
import { OverviewService } from './overview.service.js';

/** Dashboard and reports (phase 5): read-only live SQL over orders, shipments and returns. */
@Module({
  controllers: [AnalyticsController],
  providers: [OverviewService],
})
export class AnalyticsModule {}
