import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { STAFF_STOCK_REASONS, type StaffStockReason } from '@nuvora/contracts';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, NotEquals, ValidateIf } from 'class-validator';

/** Far above any real shelf, far below the 32-bit column limit. */
const MAX_QUANTITY = 1_000_000;
const MAX_NOTE_LENGTH = 500;
const MAX_PAGE = 10_000;

export class StockAdjustmentDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  variantId: string;

  @ApiPropertyOptional({ description: 'Signed change. Give this or setTo, not both.' })
  @IsOptional()
  @IsInt()
  @NotEquals(0)
  @Min(-MAX_QUANTITY)
  @Max(MAX_QUANTITY)
  delta?: number;

  @ApiPropertyOptional({ description: 'New on-hand quantity (a count). Give this or delta, not both.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_QUANTITY)
  setTo?: number;

  @ApiProperty({ enum: STAFF_STOCK_REASONS })
  @IsIn(STAFF_STOCK_REASONS)
  reason: StaffStockReason;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(MAX_NOTE_LENGTH)
  note?: string;
}

export class StockMovementsQuery {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  variantId: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE)
  page?: number;
}

export class LowStockThresholdDto {
  @ApiProperty({ nullable: true, description: 'null clears the alert.' })
  @ValidateIf((dto: LowStockThresholdDto) => dto.lowStockThreshold !== null)
  @IsInt()
  @Min(0)
  @Max(MAX_QUANTITY)
  lowStockThreshold: number | null;
}
