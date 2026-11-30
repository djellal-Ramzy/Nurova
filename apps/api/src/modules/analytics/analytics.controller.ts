import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import type { AnalyticsPeriodQuery, AttentionCounts, DashboardOverview } from '@nuvora/contracts';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { CurrentUser, RequirePermissions } from '../../common/auth/decorators.js';
import { AttentionService } from './attention.service.js';
import { OverviewService } from './overview.service.js';

const DATE_LENGTH = 10;

/** Dates are checked by resolvePeriod (one place, one error code: invalid_period). */
export class PeriodQueryDto implements AnalyticsPeriodQuery {
  @ApiPropertyOptional({ example: '2026-11-01', description: 'Store calendar date (Africa/Algiers), inclusive. Default: 30 days before "to".' })
  @IsOptional()
  @IsString()
  @MaxLength(DATE_LENGTH)
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-30', description: 'Store calendar date, inclusive; clipped to today. Default: today.' })
  @IsOptional()
  @IsString()
  @MaxLength(DATE_LENGTH)
  to?: string;
}

/** Dashboard figures (reports.read); profit only with reports.financial. */
@ApiTags('analytics')
@ApiBearerAuth()
@Controller('analytics')
export class AnalyticsController {
  constructor(
    private readonly overviewService: OverviewService,
    private readonly attention: AttentionService,
  ) {}

  @Get('overview')
  @RequirePermissions('reports.read')
  async overview(@Query() query: PeriodQueryDto, @CurrentUser() user: AuthenticatedUser): Promise<DashboardOverview> {
    return this.overviewService.overview(query, { permissions: user.permissions });
  }

  /** What waits for staff now; each count only for those who handle it. */
  @Get('attention')
  @RequirePermissions('reports.read')
  async attentionCounts(@CurrentUser() user: AuthenticatedUser): Promise<AttentionCounts> {
    return this.attention.counts(user.permissions);
  }
}
