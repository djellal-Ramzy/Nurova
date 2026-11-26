import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

/** Shopify allows three options; so do we. */
export const MAX_OPTIONS = 3;
const MAX_VALUES_PER_OPTION = 100;
export const MAX_VARIANTS = 100;
const NAME_MAX_LENGTH = 60;
const REF_MAX_LENGTH = 80;
const SKU_MAX_LENGTH = 64;
const BARCODE_MAX_LENGTH = 64;
const MAX_STOCK = 1_000_000;
const MAX_WEIGHT_GRAMS = 1_000_000;
const MAX_DIMENSION_CM = 10_000;
const MAX_POSITION = 100_000;
const DIMENSION_DECIMALS = 1;

// A price in dinars: up to 10 digits, optionally 1 or 2 decimals. Matches "2500", "2500.5", "2500.00"; rejects "-1", "2,500", "1.234".
// https://regex101.com/?flavor=javascript&regex=%5E%5Cd%7B1%2C10%7D%28%5C.%5Cd%7B1%2C2%7D%29%3F%24&flags=gm&testString=2500%0A2500.5%0A2500.00%0A-1%0A2%2C500%0A1.234
const PRICE_PATTERN = /^\d{1,10}(\.\d{1,2})?$/;

// A colour swatch: "#" and six hex digits. Matches "#1A2B3C"; rejects "red", "#123".
// https://regex101.com/?flavor=javascript&regex=%5E%23%5B0-9a-fA-F%5D%7B6%7D%24&flags=gm&testString=%231A2B3C%0Ared%0A%23123
const SWATCH_PATTERN = /^#[0-9a-fA-F]{6}$/;

// A SKU: letters, digits, "-", "_" and ".". Matches "TS-RED-M", "A.12_b"; rejects "TS RED", "TS/1".
// https://regex101.com/?flavor=javascript&regex=%5E%5BA-Za-z0-9._-%5D%2B%24&flags=gm&testString=TS-RED-M%0AA.12_b%0ATS%20RED%0ATS%2F1
const SKU_PATTERN = /^[A-Za-z0-9._-]+$/;

const isPresent = (value: unknown): boolean => value !== undefined && value !== null;
const trimmed = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value);

export class OptionValueInputDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'An existing value of this option; omit for a new one.' })
  @IsOptional()
  @IsUUID()
  id?: string;

  @ApiProperty({ description: 'Reference used by the variant combinations of this request (the id works for existing values).' })
  @IsString()
  @MinLength(1)
  @MaxLength(REF_MAX_LENGTH)
  ref: string;

  @ApiProperty({ description: 'Technical value ("M", "red").' })
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(NAME_MAX_LENGTH)
  value: string;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((dto: OptionValueInputDto) => isPresent(dto.valueAr))
  @IsString()
  @MaxLength(NAME_MAX_LENGTH)
  valueAr?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((dto: OptionValueInputDto) => isPresent(dto.valueFr))
  @IsString()
  @MaxLength(NAME_MAX_LENGTH)
  valueFr?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((dto: OptionValueInputDto) => isPresent(dto.valueEn))
  @IsString()
  @MaxLength(NAME_MAX_LENGTH)
  valueEn?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '#1A2B3C' })
  @ValidateIf((dto: OptionValueInputDto) => isPresent(dto.swatchHex))
  @Matches(SWATCH_PATTERN)
  swatchHex?: string | null;
}

export class OptionInputDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'An existing option of this product; omit for a new one.' })
  @IsOptional()
  @IsUUID()
  id?: string;

  @ApiProperty({ description: 'Technical name ("Size").' })
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(NAME_MAX_LENGTH)
  name: string;

  @ApiProperty({ description: 'Arabic label shown to customers.' })
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(NAME_MAX_LENGTH)
  nameAr: string;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((dto: OptionInputDto) => isPresent(dto.nameFr))
  @IsString()
  @MaxLength(NAME_MAX_LENGTH)
  nameFr?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((dto: OptionInputDto) => isPresent(dto.nameEn))
  @IsString()
  @MaxLength(NAME_MAX_LENGTH)
  nameEn?: string | null;

  @ApiProperty({ type: [OptionValueInputDto] })
  @IsArray()
  @ArrayMaxSize(MAX_VALUES_PER_OPTION)
  @ValidateNested({ each: true })
  @Type(() => OptionValueInputDto)
  values: OptionValueInputDto[];
}

/** Variant fields both the matrix and PATCH /api/variants/:id accept (SKU and price are required only in the matrix). */
class VariantFieldsDto {
  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((dto: VariantFieldsDto) => isPresent(dto.barcode))
  @IsString()
  @MaxLength(BARCODE_MAX_LENGTH)
  barcode?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((dto: VariantFieldsDto) => isPresent(dto.compareAtPrice))
  @Matches(PRICE_PATTERN)
  compareAtPrice?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'Never shown to customers.' })
  @ValidateIf((dto: VariantFieldsDto) => isPresent(dto.costPrice))
  @Matches(PRICE_PATTERN)
  costPrice?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((dto: VariantFieldsDto) => isPresent(dto.weightGrams))
  @IsInt()
  @Min(0)
  @Max(MAX_WEIGHT_GRAMS)
  weightGrams?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((dto: VariantFieldsDto) => isPresent(dto.lengthCm))
  @IsNumber({ maxDecimalPlaces: DIMENSION_DECIMALS })
  @Min(0)
  @Max(MAX_DIMENSION_CM)
  lengthCm?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((dto: VariantFieldsDto) => isPresent(dto.widthCm))
  @IsNumber({ maxDecimalPlaces: DIMENSION_DECIMALS })
  @Min(0)
  @Max(MAX_DIMENSION_CM)
  widthCm?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((dto: VariantFieldsDto) => isPresent(dto.heightCm))
  @IsNumber({ maxDecimalPlaces: DIMENSION_DECIMALS })
  @Min(0)
  @Max(MAX_DIMENSION_CM)
  heightCm?: number | null;

  @ApiPropertyOptional({ nullable: true, format: 'uuid', description: 'One of this product’s media.' })
  @ValidateIf((dto: VariantFieldsDto) => isPresent(dto.imageId))
  @IsUUID()
  imageId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  trackInventory?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allowBackorder?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class PatchVariantDto extends VariantFieldsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MaxLength(SKU_MAX_LENGTH)
  @Matches(SKU_PATTERN)
  sku?: string;

  @ApiPropertyOptional({ example: '2500.00' })
  @IsOptional()
  @Matches(PRICE_PATTERN)
  price?: string;

}

export class MatrixRowDto extends VariantFieldsDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'The existing variant this row keeps (its id, SKU, stock and image survive).' })
  @IsOptional()
  @IsUUID()
  id?: string;

  @ApiProperty({ type: [String], description: 'One value ref per option, in any order.' })
  @IsArray()
  @ArrayMaxSize(MAX_OPTIONS)
  @IsString({ each: true })
  combination: string[];

  @ApiProperty()
  @Transform(trimmed)
  @IsString()
  @MaxLength(SKU_MAX_LENGTH)
  @Matches(SKU_PATTERN)
  sku: string;

  @ApiProperty({ example: '2500.00' })
  @Matches(PRICE_PATTERN)
  price: string;

  @ApiPropertyOptional({ description: 'New on-hand quantity. Needs inventory.adjust.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_STOCK)
  stock?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_POSITION)
  position?: number;
}

export class SaveVariantsDto {
  @ApiProperty({ type: [OptionInputDto] })
  @IsArray()
  @ArrayMaxSize(MAX_OPTIONS)
  @ValidateNested({ each: true })
  @Type(() => OptionInputDto)
  options: OptionInputDto[];

  @ApiProperty({ type: [MatrixRowDto] })
  @IsArray()
  @ArrayMaxSize(MAX_VARIANTS)
  @ValidateNested({ each: true })
  @Type(() => MatrixRowDto)
  variants: MatrixRowDto[];
}
