import { Module } from '@nestjs/common';
import { RiskAdminController } from './risk-admin.controller.js';
import { RiskAdminService } from './risk-admin.service.js';
import { RiskService } from './risk.service.js';

/**
 * Explainable, rule-based fraud review (spec §12). Scores and holds; never
 * rejects. RiskAdminService is the back office: rules, watchlist, overrides.
 */
@Module({
  controllers: [RiskAdminController],
  providers: [RiskService, RiskAdminService],
  exports: [RiskService],
})
export class RiskModule {}
