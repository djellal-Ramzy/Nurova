import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

const TEXT_MAX_LENGTH = 500;
const MAX_VALUES = 100;
const MAX_SELECTED_OPTIONS = 50;
/** numeric(14,4): ten integer digits, four decimals. */
const NUMBER_LIMIT = 9_999_999_999;
const NUMBER_DECIMALS = 4;

/** One attribute's value; set only the field(s) its kind uses. */
export class AttributeValueInputDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  attributeId: string;

  @ApiPropertyOptional({ description: 'text kind: required.' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(TEXT_MAX_LENGTH)
  textAr?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(TEXT_MAX_LENGTH)
  textFr?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(TEXT_MAX_LENGTH)
  textEn?: string;

  @ApiPropertyOptional({ description: 'number kind.' })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: NUMBER_DECIMALS })
  @Min(-NUMBER_LIMIT)
  @Max(NUMBER_LIMIT)
  number?: number;

  @ApiPropertyOptional({ description: 'boolean kind.' })
  @IsOptional()
  @IsBoolean()
  boolean?: boolean;

  @ApiPropertyOptional({ type: [String], description: 'select: exactly one; multiselect: one or more.' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_SELECTED_OPTIONS)
  @IsUUID('all', { each: true })
  optionIds?: string[];
}

export class ProductAttributeValuesDto {
  @ApiProperty({ type: [AttributeValueInputDto] })
  @IsArray()
  @ArrayMaxSize(MAX_VALUES)
  @ValidateNested({ each: true })
  @Type(() => AttributeValueInputDto)
  values: AttributeValueInputDto[];
}
