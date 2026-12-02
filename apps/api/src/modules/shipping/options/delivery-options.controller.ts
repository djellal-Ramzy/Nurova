import { Controller, Get, Header, Query } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import type { DeliveryOptionsResponse } from '@nuvora/contracts';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Matches, Max, Min } from 'class-validator';
import { Public } from '../../../common/auth/decorators.js';
import { DeliveryOptionsService } from './delivery-options.service.js';

const MAX_WEIGHT_GRAMS = 100_000;

// A DZD amount: digits with up to two decimals. Matches "12000", "12000.50"; rejects "-1", "12,000".
// https://regex101.com/?flavor=javascript&regex=%5E%5Cd%7B1%2C9%7D(%5C.%5Cd%7B1%2C2%7D)%3F%24&testString=12000%0A12000.50%0A-1%0A12%2C000
const AMOUNT = /^\d{1,9}(\.\d{1,2})?$/;

export class DeliveryOptionsQuery {
  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  wilayaId!: number;

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  communeId!: number;

  @ApiPropertyOptional({ description: 'Parcel weight; the store default when absent' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_WEIGHT_GRAMS)
  weightGrams?: number;

  @ApiPropertyOptional({ description: 'Cart subtotal, for free-shipping thresholds' })
  @IsOptional()
  @Matches(AMOUNT)
  subtotal?: string;
}

/**
 * Storefront: delivery options for an address. Public and read-only; built
 * from local data, so a visitor choosing a commune never triggers a
 * provider call. Prices can change: not cached.
 */
@ApiTags('checkout')
@Controller('checkout')
export class DeliveryOptionsController {
  constructor(private readonly options: DeliveryOptionsService) {}

  @Get('delivery-options')
  @Public()
  @Header('Cache-Control', 'no-store')
  async deliveryOptions(@Query() query: DeliveryOptionsQuery): Promise<DeliveryOptionsResponse> {
    return this.options.deliveryOptions({ wilayaId: query.wilayaId, communeId: query.communeId }, { weightGrams: query.weightGrams, subtotal: query.subtotal });
  }
}
