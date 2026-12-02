import { ApiProperty } from '@nestjs/swagger';
import type { ChangePasswordRequest, LoginRequest } from '@nuvora/contracts';
import { normalizeEmail } from '@nuvora/validation';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

/** Trim + lowercase before validation, so " Owner@Shop.dz " is accepted and stored canonically. */
export const NormalizeEmail = (): PropertyDecorator =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? normalizeEmail(value) : value,
  );

/** RFC 5321 path limit. */
export const MAX_EMAIL_LENGTH = 254;
/**
 * Hard cap on any password input before hashing (the policy's own maximum
 * is lower); keeps Argon2 from being fed megabytes.
 */
export const MAX_PASSWORD_INPUT_LENGTH = 256;

export class LoginDto implements LoginRequest {
  @ApiProperty({ example: 'owner@nuvora.dz' })
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(MAX_EMAIL_LENGTH)
  email: string;

  @ApiProperty({ format: 'password' })
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_PASSWORD_INPUT_LENGTH)
  password: string;
}

export class ForgotPasswordRequestDto {
  @ApiProperty({ example: 'owner@nuvora.dz' })
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(MAX_EMAIL_LENGTH)
  email: string;
}

/** Tokens are 43 base64url characters; anything much longer is not one of ours. */
const MAX_TOKEN_LENGTH = 128;

export class ResetPasswordWithTokenDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_TOKEN_LENGTH)
  token: string;

  @ApiProperty({ format: 'password', description: 'Must satisfy the password policy.' })
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_PASSWORD_INPUT_LENGTH)
  newPassword: string;
}

export class ChangePasswordDto implements ChangePasswordRequest {
  @ApiProperty({ format: 'password' })
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_PASSWORD_INPUT_LENGTH)
  currentPassword: string;

  @ApiProperty({
    format: 'password',
    description: 'Must satisfy the password policy.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_PASSWORD_INPUT_LENGTH)
  newPassword: string;
}
