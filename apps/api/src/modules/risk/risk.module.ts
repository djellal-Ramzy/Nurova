import { Module } from '@nestjs/common';
import { RiskService } from './risk.service.js';

/** Explainable, rule-based fraud review (spec §12). Scores and holds; never rejects. */
@Module({
  providers: [RiskService],
  exports: [RiskService],
})
export class RiskModule {}
