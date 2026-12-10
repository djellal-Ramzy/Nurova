import { ApiPropertyOptional } from '@nestjs/swagger';
import { DISCOUNT_STATUSES, type DiscountStatus } from '@nuvora/contracts';
import { DISCOUNT_METHODS, type DiscountMethod } from '@nuvora/validation';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

const KINDS = ['basket', 'campaign'] as const;
const SEARCH_MAX = 80;
const PAGE_MAX = 10_000;

export class DiscountListQuery {
  @ApiPropertyOptional({ enum: KINDS, default: 'basket' })
  @IsOptional()
  @IsIn(KINDS)
  kind?: (typeof KINDS)[number];

  @ApiPropertyOptional({ enum: DISCOUNT_STATUSES })
  @IsOptional()
  @IsIn(DISCOUNT_STATUSES)
  status?: DiscountStatus;

  @ApiPropertyOptional({ enum: DISCOUNT_METHODS })
  @IsOptional()
  @IsIn(DISCOUNT_METHODS)
  method?: DiscountMethod;

  @ApiPropertyOptional({ maxLength: SEARCH_MAX, description: 'Name, code or page address' })
  @IsOptional()
  @IsString()
  @MaxLength(SEARCH_MAX)
  q?: string;

  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(PAGE_MAX)
  page?: number;
}

export class DiscountOrdersQuery {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(PAGE_MAX)
  page?: number;
}
