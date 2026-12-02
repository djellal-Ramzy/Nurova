import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import {
  MAX_EMAIL_LENGTH,
  MAX_PASSWORD_INPUT_LENGTH,
  NormalizeEmail,
} from '../../auth/dto/auth.dto.js';

export const USER_LOCALES = ['fr', 'ar'] as const;
export type UserLocale = (typeof USER_LOCALES)[number];

const MIN_NAME_LENGTH = 2;
const MAX_NAME_LENGTH = 120;
const MAX_SEARCH_LENGTH = 100;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

// International phone number, optional "+", 8–15 digits, single spaces allowed.
// Matches "+213 555 12 34 56" and "0555123456"; rejects "phone" and "+21".
// https://regex101.com/?flavor=javascript&regex=%5E%5C%2B%3F%5B0-9%5D(%3F%3A%20%3F%5B0-9%5D)%7B7%2C14%7D%24&testString=%2B213%20555%2012%2034%2056%0A0555123456%0Aphone%0A%2B21
const PHONE_FORMAT = /^\+?[0-9](?: ?[0-9]){7,14}$/;

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

const parseBooleanQuery = ({ value }: { value: unknown }): unknown => {
  const BOOLEAN_STRINGS: Record<string, boolean> = { true: true, false: false };
  return typeof value === 'string' ? (BOOLEAN_STRINGS[value] ?? value) : value;
};

export class CreateUserDto {
  @ApiProperty({ example: 'agent@nuvora.dz' })
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(MAX_EMAIL_LENGTH)
  email: string;

  @ApiProperty({ example: 'Amina Benali' })
  @Transform(trim)
  @IsString()
  @MinLength(MIN_NAME_LENGTH)
  @MaxLength(MAX_NAME_LENGTH)
  fullName: string;

  @ApiPropertyOptional({ example: '+213555123456' })
  @IsOptional()
  @Matches(PHONE_FORMAT)
  phone?: string;

  @ApiPropertyOptional({ enum: USER_LOCALES, default: 'fr' })
  @IsOptional()
  @IsIn(USER_LOCALES)
  locale?: UserLocale;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  roleId: string;

  @ApiProperty({
    format: 'password',
    description: 'Initial password; must satisfy the password policy.',
  })
  @IsString()
  @MaxLength(MAX_PASSWORD_INPUT_LENGTH)
  password: string;
}

export class UpdateUserDto {
  @ApiPropertyOptional()
  @IsOptional()
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(MAX_EMAIL_LENGTH)
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(MIN_NAME_LENGTH)
  @MaxLength(MAX_NAME_LENGTH)
  fullName?: string;

  @ApiPropertyOptional({
    nullable: true,
    description: 'null clears the phone number',
  })
  @IsOptional()
  @ValidateIf((_dto: UpdateUserDto, value: unknown) => value !== null)
  @Matches(PHONE_FORMAT)
  phone?: string | null;

  @ApiPropertyOptional({ enum: USER_LOCALES })
  @IsOptional()
  @IsIn(USER_LOCALES)
  locale?: UserLocale;
}

export class UpdateUserStatusDto {
  @ApiProperty()
  @IsBoolean()
  isActive: boolean;
}

export class UpdateUserRoleDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  roleId: string;
}

export class ResetUserPasswordDto {
  @ApiProperty({
    format: 'password',
    description: 'Must satisfy the password policy.',
  })
  @IsString()
  @MaxLength(MAX_PASSWORD_INPUT_LENGTH)
  newPassword: string;
}

export class ListUsersQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({
    default: DEFAULT_PAGE_SIZE,
    minimum: 1,
    maximum: MAX_PAGE_SIZE,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  pageSize = DEFAULT_PAGE_SIZE;

  @ApiPropertyOptional({
    description: 'Case-insensitive match on e-mail or full name',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(MAX_SEARCH_LENGTH)
  search?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  roleId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(parseBooleanQuery)
  @IsBoolean()
  isActive?: boolean;
}
