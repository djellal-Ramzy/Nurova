import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { DELIVERY_MODES, type DeliveryMode, type ShippingRateView, type ShippingRuleView } from '@nuvora/contracts';
import { IsBoolean, IsIn, IsInt, IsOptional, IsUUID, Matches, Max, Min } from 'class-validator';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { CurrentUser, RequestMeta, RequirePermissions, type RequestMetadata } from '../../../common/auth/decorators.js';
import { RateSyncService } from './rate-sync.service.js';
import { ShippingRatesService } from './shipping-rates.service.js';
import { ShippingRulesService } from './shipping-rules.service.js';

// A DZD amount with exactly two decimals, never negative. Matches "0.00", "650.00"; rejects "-1.00", "650", "6.5".
// https://regex101.com/?flavor=javascript&regex=%5E%5Cd%7B1%2C9%7D%5C.%5Cd%7B2%7D%24&testString=0.00%0A650.00%0A-1.00%0A650%0A6.5
const AMOUNT = /^\d{1,9}\.\d{2}$/;
const AMOUNT_MESSAGE = 'An amount with two decimals, like "650.00"';
const MAX_WEIGHT_GRAMS = 100_000;
const MAX_PRIORITY = 10_000;

export class CreateRateDto {
  @ApiProperty()
  @IsInt()
  @Min(1)
  wilayaId!: number;

  @ApiProperty({ enum: DELIVERY_MODES })
  @IsIn(DELIVERY_MODES)
  deliveryMode!: DeliveryMode;

  @ApiPropertyOptional({ nullable: true, description: 'Upper bound of the weight band; empty for the default band' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_WEIGHT_GRAMS)
  maxWeightGrams?: number | null;

  @ApiProperty({ example: '650.00' })
  @Matches(AMOUNT, { message: AMOUNT_MESSAGE })
  customerFee!: string;

  @ApiProperty({ example: '450.00' })
  @Matches(AMOUNT, { message: AMOUNT_MESSAGE })
  carrierCost!: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Matches(AMOUNT, { message: AMOUNT_MESSAGE })
  returnCost?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Matches(AMOUNT, { message: AMOUNT_MESSAGE })
  extraPerKg?: string | null;
}

export class UpdateRateDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(AMOUNT, { message: AMOUNT_MESSAGE })
  customerFee?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(AMOUNT, { message: AMOUNT_MESSAGE })
  carrierCost?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Matches(AMOUNT, { message: AMOUNT_MESSAGE })
  returnCost?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Matches(AMOUNT, { message: AMOUNT_MESSAGE })
  extraPerKg?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

class RuleFieldsDto {
  @ApiPropertyOptional({ nullable: true, description: 'Empty: every wilaya' })
  @IsOptional()
  @IsInt()
  @Min(1)
  wilayaId?: number | null;

  @ApiPropertyOptional({ enum: DELIVERY_MODES, nullable: true, description: 'Empty: every method' })
  @IsOptional()
  @IsIn(DELIVERY_MODES)
  deliveryMode?: DeliveryMode | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_WEIGHT_GRAMS)
  minWeightGrams?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_WEIGHT_GRAMS)
  maxWeightGrams?: number | null;

  @ApiPropertyOptional({ description: 'Lower first' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_PRIORITY)
  priority?: number;

  @ApiPropertyOptional({ nullable: true, description: 'Order subtotal from which delivery is free' })
  @IsOptional()
  @Matches(AMOUNT, { message: AMOUNT_MESSAGE })
  freeShippingMin?: string | null;
}

export class CreateRuleDto extends RuleFieldsDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  providerId!: string;
}

export class UpdateRuleDto extends RuleFieldsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

const actorOf = (user: AuthenticatedUser, meta: RequestMetadata) => ({ actorId: user.id, ipAddress: meta.ipAddress });

/** Rates of a connection and the store's routing rules. Reading: shipping.read; changes: shipping.manage. */
@ApiTags('shipping')
@ApiBearerAuth()
@Controller('shipping')
export class ShippingRatesController {
  constructor(
    private readonly rates: ShippingRatesService,
    private readonly sync: RateSyncService,
    private readonly rules: ShippingRulesService,
  ) {}

  @Get('connections/:id/rates')
  @RequirePermissions('shipping.read')
  async list(@Param('id', ParseUUIDPipe) id: string): Promise<ShippingRateView[]> {
    return this.rates.list(id);
  }

  @Post('connections/:id/rates')
  @RequirePermissions('shipping.manage')
  async create(@Param('id', ParseUUIDPipe) id: string, @Body() input: CreateRateDto, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<ShippingRateView> {
    return this.rates.create(id, input, actorOf(user, meta));
  }

  @Patch('rates/:rateId')
  @RequirePermissions('shipping.manage')
  async update(@Param('rateId', ParseUUIDPipe) rateId: string, @Body() input: UpdateRateDto, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<ShippingRateView> {
    return this.rates.update(rateId, input, actorOf(user, meta));
  }

  @Post('connections/:id/sync-rates')
  @HttpCode(HttpStatus.ACCEPTED)
  @RequirePermissions('shipping.manage')
  async startSync(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<{ runId: string }> {
    return this.sync.start(id, 'manual', actorOf(user, meta));
  }

  @Get('rules')
  @RequirePermissions('shipping.read')
  async listRules(): Promise<ShippingRuleView[]> {
    return this.rules.list();
  }

  @Post('rules')
  @RequirePermissions('shipping.manage')
  async createRule(@Body() input: CreateRuleDto, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<ShippingRuleView> {
    return this.rules.create(input, actorOf(user, meta));
  }

  @Patch('rules/:ruleId')
  @RequirePermissions('shipping.manage')
  async updateRule(@Param('ruleId', ParseUUIDPipe) ruleId: string, @Body() input: UpdateRuleDto, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<ShippingRuleView> {
    return this.rules.update(ruleId, input, actorOf(user, meta));
  }
}
