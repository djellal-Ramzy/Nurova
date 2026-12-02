import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import {
  RISK_OVERRIDES,
  WATCHLIST_MAX_DAYS,
  WATCHLIST_SEVERITIES,
  type AddWatchlistRequest,
  type LiftWatchlistRequest,
  type RiskOverride,
  type RiskOverrideView,
  type RiskRuleView,
  type SetRiskOverrideRequest,
  type UpdateRiskRuleRequest,
  type WatchlistEntryView,
  type WatchlistSeverity,
} from '@nuvora/contracts';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { CurrentUser, RequestMeta, RequirePermissions, type RequestMetadata } from '../../common/auth/decorators.js';
import { RiskAdminService, type RiskStaff } from './risk-admin.service.js';

const PHONE_MAX_LENGTH = 30;
const REASON_MAX_LENGTH = 500;

class UpdateRiskRuleDto implements UpdateRiskRuleRequest {
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  weight?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ description: 'Only the rule’s own numeric settings.' })
  @IsOptional()
  @IsObject()
  params?: Record<string, number>;
}

class AddWatchlistDto implements AddWatchlistRequest {
  @ApiProperty({ example: '0555 12 34 56' })
  @IsString()
  @MaxLength(PHONE_MAX_LENGTH)
  phone!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(REASON_MAX_LENGTH)
  reason!: string;

  @ApiProperty({ enum: WATCHLIST_SEVERITIES })
  @IsIn(WATCHLIST_SEVERITIES)
  severity!: WatchlistSeverity;

  @ApiProperty({ minimum: 1, maximum: WATCHLIST_MAX_DAYS })
  @IsInt()
  @Min(1)
  @Max(WATCHLIST_MAX_DAYS)
  days!: number;
}

class LiftWatchlistDto implements LiftWatchlistRequest {
  @ApiProperty()
  @IsString()
  @MaxLength(REASON_MAX_LENGTH)
  reason!: string;
}

class SetRiskOverrideDto implements SetRiskOverrideRequest {
  @ApiProperty()
  @IsString()
  @MaxLength(PHONE_MAX_LENGTH)
  phone!: string;

  @ApiProperty({ enum: RISK_OVERRIDES, nullable: true })
  @ValidateIf((_object, value) => value !== null)
  @IsIn(RISK_OVERRIDES)
  override!: RiskOverride | null;

  @ApiProperty()
  @IsString()
  @MaxLength(REASON_MAX_LENGTH)
  reason!: string;
}

class WatchlistQueryDto {
  @ApiPropertyOptional({ description: 'One phone, any format.' })
  @IsOptional()
  @IsString()
  @MaxLength(PHONE_MAX_LENGTH)
  phone?: string;

  @ApiPropertyOptional({ description: 'Only entries neither lifted nor expired.' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value === true || value === 'true')
  @IsBoolean()
  active?: boolean;
}

const staffOf = (user: AuthenticatedUser, meta: RequestMetadata): RiskStaff => ({ id: user.id, ipAddress: meta.ipAddress });

/** Risk administration (spec §12): reading needs customers.read, changes customers.manage_risk. */
@ApiTags('risk (staff)')
@ApiBearerAuth()
@Controller('risk')
export class RiskAdminController {
  constructor(private readonly risk: RiskAdminService) {}

  @Get('rules')
  @RequirePermissions('customers.read')
  async rules(): Promise<RiskRuleView[]> {
    return this.risk.rules();
  }

  @Patch('rules/:key')
  @RequirePermissions('customers.manage_risk')
  async updateRule(@Param('key') key: string, @Body() input: UpdateRiskRuleDto, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<RiskRuleView> {
    return this.risk.updateRule(key, input, staffOf(user, meta));
  }

  @Get('watchlist')
  @RequirePermissions('customers.read')
  async watchlist(@Query() query: WatchlistQueryDto): Promise<WatchlistEntryView[]> {
    return this.risk.watchlist(query);
  }

  @Post('watchlist')
  @RequirePermissions('customers.manage_risk')
  async addToWatchlist(@Body() input: AddWatchlistDto, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<WatchlistEntryView> {
    return this.risk.addToWatchlist(input, staffOf(user, meta));
  }

  @Post('watchlist/:id/lift')
  @RequirePermissions('customers.manage_risk')
  @HttpCode(HttpStatus.OK)
  async lift(@Param('id', ParseUUIDPipe) id: string, @Body() input: LiftWatchlistDto, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<WatchlistEntryView> {
    return this.risk.lift(id, input.reason, staffOf(user, meta));
  }

  @Get('overrides')
  @RequirePermissions('customers.read')
  async overrides(): Promise<RiskOverrideView[]> {
    return this.risk.overrides();
  }

  /** Sets or removes a customer's trusted / blocked mark. Answers the mark, or null when removed. */
  @Put('overrides')
  @RequirePermissions('customers.manage_risk')
  async setOverride(@Body() input: SetRiskOverrideDto, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<RiskOverrideView | null> {
    return this.risk.setOverride(input, staffOf(user, meta));
  }
}
