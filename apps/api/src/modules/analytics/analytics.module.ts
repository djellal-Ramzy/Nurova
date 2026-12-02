import { Module } from '@nestjs/common';
import { AnalyticsController } from './analytics.controller.js';
import { AttentionService } from './attention.service.js';
import { OverviewService } from './overview.service.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

/** Dashboard and reports (phase 5): read-only live SQL over orders, shipments and returns. */
@Module({
  controllers: [AnalyticsController, ReportsController],
  providers: [OverviewService, AttentionService, ReportsService],
})
export class AnalyticsModule {}
