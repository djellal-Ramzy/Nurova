import { Controller, Get, Module, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import type { AttributionReport, AttributionReportQuery } from '@nuvora/contracts';
import { IsIn, IsISO8601, IsOptional } from 'class-validator';
import type { Response } from 'express';
import { toCsv } from '../analytics/csv.js';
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

  @ApiPropertyOptional({ enum: ['json', 'csv'], description: 'csv: a UTF-8 file with a BOM, for spreadsheets.' })
  @IsOptional()
  @IsIn(['json', 'csv'])
  format?: 'json' | 'csv';
}

const ATTRIBUTION_CSV_COLUMNS = ['source', 'medium', 'campaign', 'orders', 'confirmed', 'delivered', 'returned', 'cancelled', 'delivered_revenue'] as const;

@ApiTags('reports')
@ApiBearerAuth()
@Controller('reports')
export class AttributionReportController {
  constructor(private readonly reports: AttributionReportService) {}

  @Get('attribution')
  @RequirePermissions('reports.read')
  async attribution(@Query() query: AttributionReportQueryDto, @Res({ passthrough: true }) response: Response): Promise<AttributionReport | string> {
    const report = await this.reports.report(query);
    if (query.format !== 'csv') return report;
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', `attachment; filename="report-attribution-${report.from.slice(0, 'YYYY-MM-DD'.length)}-${report.to.slice(0, 'YYYY-MM-DD'.length)}.csv"`);
    return toCsv(ATTRIBUTION_CSV_COLUMNS, report.rows.map((row) => [row.source, row.medium, row.campaign, row.orders, row.confirmed, row.delivered, row.returned, row.cancelled, row.deliveredRevenue]));
  }
}

/** Ad attribution (task G1): stored with the order, reported per source and campaign. */
@Module({
  controllers: [AttributionReportController],
  providers: [AttributionRecorder, AttributionReportService],
  exports: [AttributionRecorder],
})
export class AttributionModule {}
