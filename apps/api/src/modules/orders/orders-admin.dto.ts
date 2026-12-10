import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  CONFIRMATION_STATUSES,
  DELIVERY_MODES,
  ORDER_ACTIONS,
  ORDER_LIST_SORTS,
  ORDER_LIST_TABS,
  ORDER_STATUSES,
  RISK_LEVELS,
  type ConfirmationStatus,
  type DeliveryMode,
  type EditOrderRequest,
  type OrderAction,
  type OrderListFilters,
  type OrderListQuery,
  type OrderListSort,
  type OrderListTab,
  type OrderStatus,
  type RiskLevel,
  type TransitionOrderRequest,
} from '@nuvora/contracts';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, MaxLength, Min, ValidateNested, Max } from 'class-validator';

const QUERY_MAX_LENGTH = 80;
const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 25;
const COMMENT_MAX_LENGTH = 500;
const NAME_MAX_LENGTH = 120;
const PHONE_MAX_LENGTH = 30;
const ADDRESS_MAX_LENGTH = 255;
const MAX_LINES = 20;
const MAX_QUANTITY = 1000;
const REASON_MAX_LENGTH = 40;

const trimmed = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value);

/** The filters shared by the list and the export. */
export class OrderFiltersDto implements OrderListFilters {
  @ApiPropertyOptional({ enum: ORDER_LIST_TABS, default: 'all' })
  @IsOptional()
  @IsIn(ORDER_LIST_TABS)
  tab?: OrderListTab;

  @ApiPropertyOptional({ enum: ORDER_STATUSES })
  @IsOptional()
  @IsIn(ORDER_STATUSES)
  status?: OrderStatus;

  @ApiPropertyOptional({ enum: CONFIRMATION_STATUSES })
  @IsOptional()
  @IsIn(CONFIRMATION_STATUSES)
  confirmationStatus?: ConfirmationStatus;

  @ApiPropertyOptional({ enum: RISK_LEVELS })
  @IsOptional()
  @IsIn(RISK_LEVELS)
  riskLevel?: RiskLevel;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  wilayaId?: number;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  providerId?: string;

  @ApiPropertyOptional({ enum: DELIVERY_MODES })
  @IsOptional()
  @IsIn(DELIVERY_MODES)
  deliveryMode?: DeliveryMode;

  @ApiPropertyOptional({ example: '2026-11-01' })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-30' })
  @IsOptional()
  @IsISO8601()
  to?: string;

  @ApiPropertyOptional({ description: 'Order number, phone in any format, or name.' })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(QUERY_MAX_LENGTH)
  q?: string;
}

export class OrderListQueryDto extends OrderFiltersDto implements OrderListQuery {
  @ApiPropertyOptional({ enum: ORDER_LIST_SORTS, default: 'newest' })
  @IsOptional()
  @IsIn(ORDER_LIST_SORTS)
  sort?: OrderListSort;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: DEFAULT_PAGE_SIZE })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  pageSize?: number;
}

export class TransitionOrderDto implements TransitionOrderRequest {
  @ApiProperty({ enum: ORDER_ACTIONS })
  @IsIn(ORDER_ACTIONS)
  action!: OrderAction;

  @ApiProperty()
  @IsInt()
  @Min(0)
  expectedVersion!: number;

  @ApiPropertyOptional({ description: 'Required to cancel (CANCEL_REASONS) and to start a return (RETURN_REASONS).' })
  @IsOptional()
  @IsString()
  @MaxLength(REASON_MAX_LENGTH)
  reasonCode?: string;

  @ApiPropertyOptional({ description: 'Required to confirm an order held for review.' })
  @IsOptional()
  @IsString()
  @MaxLength(COMMENT_MAX_LENGTH)
  comment?: string;
}

class EditCustomerDto {
  @IsOptional()
  @IsString()
  @MaxLength(NAME_MAX_LENGTH)
  fullName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(PHONE_MAX_LENGTH)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(PHONE_MAX_LENGTH)
  phoneAlt?: string | null;
}

class EditDestinationDto {
  @IsInt()
  @Min(1)
  wilayaId!: number;

  @IsInt()
  @Min(1)
  communeId!: number;

  @IsOptional()
  @IsString()
  @MaxLength(ADDRESS_MAX_LENGTH)
  addressLine?: string | null;
}

class EditShippingDto {
  @IsIn(DELIVERY_MODES)
  deliveryMode!: DeliveryMode;

  @IsOptional()
  @IsUUID()
  connectionId?: string;

  @IsOptional()
  @IsUUID()
  stopDeskId?: string;
}

class EditLineDto {
  @IsUUID()
  variantId!: string;

  @IsInt()
  @Min(1)
  @Max(MAX_QUANTITY)
  quantity!: number;
}

export class EditOrderDto implements EditOrderRequest {
  @ApiProperty()
  @IsInt()
  @Min(0)
  expectedVersion!: number;

  @ApiPropertyOptional({ type: EditCustomerDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => EditCustomerDto)
  customer?: EditCustomerDto;

  @ApiPropertyOptional({ type: EditDestinationDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => EditDestinationDto)
  destination?: EditDestinationDto;

  @ApiPropertyOptional({ type: EditShippingDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => EditShippingDto)
  shipping?: EditShippingDto;

  @ApiPropertyOptional({ type: [EditLineDto], description: 'Replaces the order lines.' })
  @IsOptional()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => EditLineDto)
  items?: EditLineDto[];

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  reprice?: boolean;

  @ApiPropertyOptional({ default: false, description: 'Confirms that the edit removes the order discount (its minimum is no longer reached).' })
  @IsOptional()
  @IsBoolean()
  confirmDiscountRemoval?: boolean;
}
