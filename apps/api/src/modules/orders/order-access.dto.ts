import { Injectable, NotFoundException, type PipeTransform } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CUSTOMER_CANCEL_REASONS, type CancelOrderRequest, type CustomerCancelReason, type TrackOrderRequest } from '@nuvora/contracts';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class CancelOrderDto implements CancelOrderRequest {
  @ApiPropertyOptional({ enum: CUSTOMER_CANCEL_REASONS, description: 'Defaults to customer_request' })
  @IsOptional()
  @IsIn(CUSTOMER_CANCEL_REASONS)
  reason?: CustomerCancelReason;
}

// An order number as the database makes it. Matches "NV-2026-000123"; rejects "NV-2026-", "../x" and "nv-2026-000123".
// https://regex101.com/?flavor=javascript&regex=%5ENV-%5Cd%7B4%7D-%5Cd%7B6%2C12%7D%24&testString=NV-2026-000123%0ANV-2026-%0A..%2Fx%0Anv-2026-000123
export const ORDER_NUMBER_PATTERN = /^NV-\d{4}-\d{6,12}$/;

/** A malformed order number is answered like an unknown one (404), so the route reveals nothing either way. */
@Injectable()
export class OrderNumberPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (!ORDER_NUMBER_PATTERN.test(value)) throw new NotFoundException({ message: 'Order not found', code: 'order_not_found' });
    return value;
  }
}

const MAX_LOOKUP_FIELD_LENGTH = 40;

/** Free text on purpose: a malformed number or phone is just a failed lookup (counted like any other). */
export class TrackOrderDto implements TrackOrderRequest {
  @ApiProperty({ example: 'NV-2026-000123' })
  @IsString()
  @MaxLength(MAX_LOOKUP_FIELD_LENGTH)
  orderNumber!: string;

  @ApiProperty({ example: '0555 12 34 56' })
  @IsString()
  @MaxLength(MAX_LOOKUP_FIELD_LENGTH)
  phone!: string;
}
