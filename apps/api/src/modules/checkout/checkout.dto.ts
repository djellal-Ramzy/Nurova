import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DELIVERY_MODES, MAX_CART_LINE_QUANTITY, type CheckoutConsent, type CheckoutSourceInput, type ContentLocaleKey, type DeliveryMode } from '@nuvora/contracts';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

const LOCALES: readonly ContentLocaleKey[] = ['ar', 'fr', 'en'];
const SOURCE_TYPES = ['cart', 'items'] as const;
const MAX_BUY_NOW_LINES = 10;
const MAX_NAME = 120;
const MAX_PHONE_INPUT = 32;
const MAX_EMAIL = 254;
const MAX_ADDRESS = 255;
const MAX_NOTE = 500;
const MAX_TOKEN = 200;
const MAX_HONEYPOT = 200;
const MAX_WILAYA_ID = 999;
const MAX_COMMUNE_ID = 99_999;
/** Room for a typed code with spaces around it; the pattern is checked after normalising. */
const MAX_COUPON_INPUT = 64;

// A positive amount in DZD with up to two decimals. Matches "3100", "3100.5" and "3100.00"; rejects "-1", "3,100" and "1.005".
// https://regex101.com/?flavor=javascript&regex=%5E%5Cd%7B1%2C10%7D(%3F%3A%5C.%5Cd%7B1%2C2%7D)%3F%24&testString=3100%0A3100.5%0A3100.00%0A-1%0A3%2C100%0A1.005
const AMOUNT = /^\d{1,10}(?:\.\d{1,2})?$/;

export class LineItemDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  variantId!: string;

  @ApiProperty({ minimum: 1, maximum: MAX_CART_LINE_QUANTITY })
  @IsInt()
  @Min(1)
  @Max(MAX_CART_LINE_QUANTITY)
  quantity!: number;
}

export class CheckoutSourceDto {
  @ApiProperty({ enum: SOURCE_TYPES })
  @IsIn(SOURCE_TYPES)
  type!: CheckoutSourceInput['type'];

  @ApiPropertyOptional({ type: [LineItemDto], description: 'Buy Now only: 1 to 10 lines' })
  @ValidateIf((source: CheckoutSourceDto) => source.type === 'items')
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_BUY_NOW_LINES)
  @ValidateNested({ each: true })
  @Type(() => LineItemDto)
  items?: LineItemDto[];
}

export class ShippingChoiceDto {
  @ApiProperty({ enum: DELIVERY_MODES })
  @IsIn(DELIVERY_MODES)
  deliveryMode!: DeliveryMode;

  @ApiPropertyOptional({ format: 'uuid', description: 'Only when the store lets customers choose the carrier' })
  @IsOptional()
  @IsUUID()
  connectionId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  stopDeskId?: string;
}

export class QuoteDestinationDto {
  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(MAX_WILAYA_ID)
  wilayaId!: number;

  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(MAX_COMMUNE_ID)
  communeId!: number;
}

export class OrderDestinationDto extends QuoteDestinationDto {
  @ApiPropertyOptional({ maxLength: MAX_ADDRESS })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_ADDRESS)
  addressLine?: string;
}

export class CheckoutCustomerDto {
  @ApiProperty({ maxLength: MAX_NAME })
  @IsString()
  @MaxLength(MAX_NAME)
  fullName!: string;

  @ApiProperty({ description: 'Algerian number, any usual spelling (0555 12 34 56, +213…)' })
  @IsString()
  @MaxLength(MAX_PHONE_INPUT)
  phone!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(MAX_PHONE_INPUT)
  phoneAlt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  @MaxLength(MAX_EMAIL)
  email?: string;
}

export class CheckoutQuoteDto {
  @ApiProperty({ type: CheckoutSourceDto })
  @ValidateNested()
  @Type(() => CheckoutSourceDto)
  source!: CheckoutSourceDto;

  @ApiProperty({ enum: LOCALES })
  @IsIn(LOCALES)
  locale!: ContentLocaleKey;

  @ApiProperty({ type: QuoteDestinationDto })
  @ValidateNested()
  @Type(() => QuoteDestinationDto)
  destination!: QuoteDestinationDto;

  @ApiProperty({ type: ShippingChoiceDto })
  @ValidateNested()
  @Type(() => ShippingChoiceDto)
  shipping!: ShippingChoiceDto;

  @ApiPropertyOptional({ maxLength: MAX_COUPON_INPUT, description: 'Discount code as typed (case and spaces ignored)' })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_COUPON_INPUT)
  couponCode?: string;
}

export class CheckoutConsentDto implements CheckoutConsent {
  @ApiProperty({ description: 'Ads consent: without it, ad-pixel browser ids are never stored.' })
  @IsBoolean()
  ads!: boolean;

  @ApiPropertyOptional({ description: 'Agreed to receive offers.' })
  @IsOptional()
  @IsBoolean()
  marketing?: boolean;
}

export class PlaceOrderDto {
  @ApiProperty({ type: CheckoutSourceDto })
  @ValidateNested()
  @Type(() => CheckoutSourceDto)
  source!: CheckoutSourceDto;

  @ApiProperty({ enum: LOCALES })
  @IsIn(LOCALES)
  locale!: ContentLocaleKey;

  @ApiProperty({ type: CheckoutCustomerDto })
  @ValidateNested()
  @Type(() => CheckoutCustomerDto)
  customer!: CheckoutCustomerDto;

  @ApiProperty({ type: OrderDestinationDto })
  @ValidateNested()
  @Type(() => OrderDestinationDto)
  destination!: OrderDestinationDto;

  @ApiProperty({ type: ShippingChoiceDto })
  @ValidateNested()
  @Type(() => ShippingChoiceDto)
  shipping!: ShippingChoiceDto;

  @ApiPropertyOptional({ maxLength: MAX_NOTE })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_NOTE)
  note?: string;

  @ApiPropertyOptional({ maxLength: MAX_COUPON_INPUT, description: 'Discount code as typed (case and spaces ignored)' })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_COUPON_INPUT)
  couponCode?: string;

  @ApiProperty({ example: '3100.00' })
  @IsString()
  @Matches(AMOUNT)
  expectedTotal!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(MAX_TOKEN)
  quoteToken!: string;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true, description: 'firstTouch / lastTouch campaign data noted by the storefront (and fbp, fbc, ttp). Untrusted: unknown keys are dropped and values capped by the server.' })
  @IsOptional()
  @IsObject()
  attribution?: Record<string, unknown>;

  @ApiPropertyOptional({ type: CheckoutConsentDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => CheckoutConsentDto)
  consent?: CheckoutConsentDto;

  @ApiPropertyOptional({ description: 'Leave empty' })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_HONEYPOT)
  website?: string;
}
