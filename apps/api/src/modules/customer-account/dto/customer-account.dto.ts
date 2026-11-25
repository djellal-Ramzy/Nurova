import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  CUSTOMER_LOCALES,
  TERMS_VERSION,
  type AccountAddressRequest,
  type CustomerLocale,
  type UpdateCustomerProfileRequest,
} from '@nuvora/contracts';
import { normalizeAlgerianPhone } from '@nuvora/validation';
import { Transform, Type } from 'class-transformer';
import { Equals, IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { MAX_PASSWORD_INPUT_LENGTH } from '../../auth/dto/auth.dto.js';

const MAX_NAME_LENGTH = 100;
const MAX_ADDRESS_LENGTH = 200;
const MAX_PHONE_INPUT_LENGTH = 32;
/** Official wilaya codes run from 1 to 58 (69 with the 2025 additions); leave room. */
const MAX_WILAYA_CODE = 99;
const MAX_PAGE = 1000;
/** Swagger example: Algiers. */
const EXAMPLE_WILAYA = 16;

// E.164 form of an Algerian number. Matches "+213555123456" and "+21321234567"; rejects "0555123456" and "+33612345678".
// https://regex101.com/?flavor=javascript&regex=%5E%5C%2B213(%3F%3A%5B567%5D%5Cd%7B8%7D%7C%5B234%5D%5Cd%7B7%7D)%24&testString=%2B213555123456%0A%2B21321234567%0A0555123456%0A%2B33612345678
const ALGERIAN_E164 = /^\+213(?:[567]\d{8}|[234]\d{7})$/;

const trimmed = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value);

export class UpdateCustomerProfileDto implements UpdateCustomerProfileRequest {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_NAME_LENGTH)
  fullName?: string;

  @ApiPropertyOptional({ nullable: true, example: '0555 12 34 56' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? (normalizeAlgerianPhone(value) ?? value) : value))
  @IsString()
  @MaxLength(MAX_PHONE_INPUT_LENGTH)
  @Matches(ALGERIAN_E164, { message: 'phone must be an Algerian mobile or landline number' })
  phone?: string | null;

  @ApiPropertyOptional({ enum: CUSTOMER_LOCALES })
  @IsOptional()
  @IsIn(CUSTOMER_LOCALES)
  locale?: CustomerLocale;
}

export class AccountAddressDto implements AccountAddressRequest {
  @ApiProperty({ example: EXAMPLE_WILAYA })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_WILAYA_CODE)
  wilayaId: number;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  communeId?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(MAX_ADDRESS_LENGTH)
  addressLine?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(MAX_ADDRESS_LENGTH)
  landmark?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

export class UpdateAccountAddressDto extends PartialType(AccountAddressDto) {}

/** The welcome screen after a first Google sign-up. */
export class OnboardingDto {
  @ApiProperty({ enum: [true] })
  @Equals(true, { message: 'the terms must be accepted' })
  acceptTerms: true;

  @ApiProperty({ example: TERMS_VERSION })
  @Equals(TERMS_VERSION, { message: 'the terms have changed: reload the page' })
  termsVersion: string;

  @ApiProperty()
  @IsBoolean()
  marketingOptIn: boolean;
}

export class MarketingConsentDto {
  @ApiProperty()
  @IsBoolean()
  granted: boolean;
}

export class DeleteAccountDto {
  @ApiPropertyOptional({ format: 'password', description: 'Required unless the account has no password (Google only).' })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_PASSWORD_INPUT_LENGTH)
  password?: string;
}

export class OrdersPageQuery {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE)
  page?: number;
}

export class UnsubscribeQuery {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_ADDRESS_LENGTH)
  token: string;
}
