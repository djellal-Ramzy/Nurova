import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CUSTOMER_LOCALES, TERMS_VERSION, type CustomerLocale, type RegisterCustomerRequest } from '@nuvora/contracts';
import { normalizeAlgerianPhone } from '@nuvora/validation';
import { Transform } from 'class-transformer';
import { Equals, IsBoolean, IsEmail, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { MAX_EMAIL_LENGTH, MAX_PASSWORD_INPUT_LENGTH, NormalizeEmail } from '../../auth/dto/auth.dto.js';

const MAX_NAME_LENGTH = 100;
const MAX_PHONE_INPUT_LENGTH = 32;
/** Tokens are 43 base64url characters; anything much longer is not one of ours. */
const MAX_TOKEN_LENGTH = 128;

// The E.164 form normalizeAlgerianPhone produces. Matches "+213555123456" and "+21321234567"; rejects "0555123456" and "+33612345678".
// https://regex101.com/?flavor=javascript&regex=%5E%5C%2B213(%3F%3A%5B567%5D%5Cd%7B8%7D%7C%5B234%5D%5Cd%7B7%7D)%24&testString=%2B213555123456%0A%2B21321234567%0A0555123456%0A%2B33612345678
const ALGERIAN_E164 = /^\+213(?:[567]\d{8}|[234]\d{7})$/;

/** "0555 12 34 56" → "+213555123456"; anything not Algerian is kept as typed and refused by @Matches. */
const NormalizePhone = (): PropertyDecorator =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? (normalizeAlgerianPhone(value) ?? value) : value,
  );

export class RegisterCustomerDto implements RegisterCustomerRequest {
  @ApiProperty({ example: 'amina@example.dz' })
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(MAX_EMAIL_LENGTH)
  email: string;

  @ApiProperty({ format: 'password', description: 'Must satisfy the password policy.' })
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_PASSWORD_INPUT_LENGTH)
  password: string;

  @ApiProperty({ example: 'Amina Benali' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_NAME_LENGTH)
  fullName: string;

  @ApiPropertyOptional({ example: '0555 12 34 56' })
  @IsOptional()
  @NormalizePhone()
  @IsString()
  @MaxLength(MAX_PHONE_INPUT_LENGTH)
  @Matches(ALGERIAN_E164, { message: 'phone must be an Algerian mobile or landline number' })
  phone?: string;

  @ApiProperty({ enum: CUSTOMER_LOCALES })
  @IsIn(CUSTOMER_LOCALES)
  locale: CustomerLocale;

  @ApiProperty()
  @IsBoolean()
  marketingOptIn: boolean;

  @ApiProperty({ enum: [true] })
  @Equals(true, { message: 'the terms must be accepted' })
  acceptTerms: true;

  @ApiProperty({ example: TERMS_VERSION })
  @Equals(TERMS_VERSION, { message: 'the terms have changed: reload the page' })
  termsVersion: string;
}

/** A link token alone: e-mail change confirmation. */
export class LinkTokenDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_TOKEN_LENGTH)
  token: string;
}

/** Verification needs the password chosen at sign-up as well as the link. */
export class VerifyEmailDto extends LinkTokenDto {
  @ApiProperty({ format: 'password' })
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_PASSWORD_INPUT_LENGTH)
  password: string;
}

export class ResendVerificationDto {
  @ApiProperty({ example: 'amina@example.dz' })
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(MAX_EMAIL_LENGTH)
  email: string;
}

export class ForgotPasswordDto extends ResendVerificationDto {}

export class ResetPasswordDto extends LinkTokenDto {
  @ApiProperty({ format: 'password', description: 'Must satisfy the password policy.' })
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_PASSWORD_INPUT_LENGTH)
  newPassword: string;
}

export class ChangeEmailDto {
  @ApiProperty({ example: 'amina.new@example.dz' })
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(MAX_EMAIL_LENGTH)
  newEmail: string;

  @ApiProperty({ format: 'password' })
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_PASSWORD_INPUT_LENGTH)
  password: string;
}
