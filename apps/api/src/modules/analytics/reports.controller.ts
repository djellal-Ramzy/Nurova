import { Controller, Get, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import type { Report, ReportKind, ReportQuery, ReportRowOf } from '@nuvora/contracts';
import { IsIn, IsOptional } from 'class-validator';
import type { Response } from 'express';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { CurrentUser, RequirePermissions } from '../../common/auth/decorators.js';
import { PeriodQueryDto } from './analytics.controller.js';
import { toCsv } from './csv.js';
import { CSV_SHAPE, ReportsService } from './reports.service.js';

const FORMATS = ['json', 'csv'] as const;

export class ReportQueryDto extends PeriodQueryDto implements ReportQuery {
  @ApiPropertyOptional({ enum: FORMATS, description: 'csv: a UTF-8 file with a BOM, for spreadsheets.' })
  @IsOptional()
  @IsIn(FORMATS)
  format?: (typeof FORMATS)[number];
}

/**
 * Reports (reports.read; product margins with reports.financial). Fixed
 * paths, one per report, next to /reports/attribution (attribution module).
 */
@ApiTags('reports')
@ApiBearerAuth()
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('sales')
  @RequirePermissions('reports.read')
  async sales(@Query() query: ReportQueryDto, @CurrentUser() user: AuthenticatedUser, @Res({ passthrough: true }) response: Response) {
    return this.answer('sales', query, user, response);
  }

  @Get('products')
  @RequirePermissions('reports.read')
  async products(@Query() query: ReportQueryDto, @CurrentUser() user: AuthenticatedUser, @Res({ passthrough: true }) response: Response) {
    return this.answer('products', query, user, response);
  }

  @Get('wilayas')
  @RequirePermissions('reports.read')
  async wilayas(@Query() query: ReportQueryDto, @CurrentUser() user: AuthenticatedUser, @Res({ passthrough: true }) response: Response) {
    return this.answer('wilayas', query, user, response);
  }

  @Get('confirmation')
  @RequirePermissions('reports.read')
  async confirmation(@Query() query: ReportQueryDto, @CurrentUser() user: AuthenticatedUser, @Res({ passthrough: true }) response: Response) {
    return this.answer('confirmation', query, user, response);
  }

  @Get('carriers')
  @RequirePermissions('reports.read')
  async carriers(@Query() query: ReportQueryDto, @CurrentUser() user: AuthenticatedUser, @Res({ passthrough: true }) response: Response) {
    return this.answer('carriers', query, user, response);
  }

  private async answer<K extends ReportKind>(kind: K, query: ReportQueryDto, user: AuthenticatedUser, response: Response): Promise<Report<ReportRowOf[K]> | string> {
    const report = await this.reports.report(kind, query, { permissions: user.permissions });
    if (query.format !== 'csv') return report;
    const shape = CSV_SHAPE[kind];
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', `attachment; filename="report-${kind}-${report.period.from}-${report.period.to}.csv"`);
    return toCsv(shape.columns, report.rows.map((row) => shape.line(row)));
  }
}
