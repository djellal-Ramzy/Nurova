import { Controller, Get, Module, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import type { AttributionReport, AttributionReportQuery } from '@nuvora/contracts';
import { IsISO8601, IsOptional } from 'class-validator';
import { RequirePermissions } from '../../common/auth/decorators.js';
import { AttributionRecorder } from './attribution-recorder.js';
import { AttributionReportService } from './attribution-report.service.js';

class AttributionReportQueryDto implements AttributionReportQuery {
  @ApiPropertyOptional({ description: 'Orders placed from (inclusive); 30 days before "to" by default.' })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({ description: 'Orders placed before (exclusive); now by default.' })
  @IsOptional()
  @IsISO8601()
  to?: string;
}

@ApiTags('reports')
@ApiBearerAuth()
@Controller('reports')
export class AttributionReportController {
  constructor(private readonly reports: AttributionReportService) {}

  @Get('attribution')
  @RequirePermissions('reports.read')
  async attribution(@Query() query: AttributionReportQueryDto): Promise<AttributionReport> {
    return this.reports.report(query);
  }
}

/** Ad attribution (task G1): stored with the order, reported per source and campaign. */
@Module({
  controllers: [AttributionReportController],
  providers: [AttributionRecorder, AttributionReportService],
  exports: [AttributionRecorder],
})
export class AttributionModule {}
