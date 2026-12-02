import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MAX_RELATED_PRODUCTS, PRODUCT_SORTS, PRODUCT_STATUSES, STOCK_FILTERS, type ProductSort, type ProductStatus, type StockFilter } from '@nuvora/contracts';
import { SLUG_MAX_LENGTH, SLUG_PATTERN } from '@nuvora/validation';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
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

const TITLE_MAX_LENGTH = 200;
const DESCRIPTION_MAX_LENGTH = 20_000;
const SHORT_DESCRIPTION_MAX_LENGTH = 500;
const SEO_TITLE_MAX_LENGTH = 120;
const SEO_DESCRIPTION_MAX_LENGTH = 320;
const NAME_MAX_LENGTH = 80;
const TAG_MAX_LENGTH = 50;
const MAX_TAGS = 30;
const MAX_CATEGORIES = 20;
const MAX_BULK = 100;
const QUERY_MAX_LENGTH = 100;
const MAX_PAGE = 10_000;
const MAX_PAGE_SIZE = 100;
export const DEFAULT_PAGE_SIZE = 25;
const MAX_PRICE = 99_999_999;

const isPresent = (value: unknown): boolean => value !== undefined && value !== null;
const trimmed = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value);

export class ProductTranslationDto {
  @ApiProperty()
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(TITLE_MAX_LENGTH)
  title: string;

  @ApiProperty({ description: 'Lowercase Latin letters, digits and single hyphens.' })
  @IsString()
  @MaxLength(SLUG_MAX_LENGTH)
  @Matches(SLUG_PATTERN)
  slug: string;

  @ApiPropertyOptional({ description: 'Markdown.', nullable: true })
  @ValidateIf((dto: ProductTranslationDto) => isPresent(dto.description))
  @IsString()
  @MaxLength(DESCRIPTION_MAX_LENGTH)
  description?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((dto: ProductTranslationDto) => isPresent(dto.shortDescription))
  @IsString()
  @MaxLength(SHORT_DESCRIPTION_MAX_LENGTH)
  shortDescription?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((dto: ProductTranslationDto) => isPresent(dto.seoTitle))
  @IsString()
  @MaxLength(SEO_TITLE_MAX_LENGTH)
  seoTitle?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((dto: ProductTranslationDto) => isPresent(dto.seoDescription))
  @IsString()
  @MaxLength(SEO_DESCRIPTION_MAX_LENGTH)
  seoDescription?: string | null;
}

export class CreateProductTranslationsDto {
  @ApiProperty({ type: ProductTranslationDto })
  @IsObject()
  @ValidateNested()
  @Type(() => ProductTranslationDto)
  ar: ProductTranslationDto;

  @ApiPropertyOptional({ type: ProductTranslationDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ProductTranslationDto)
  fr?: ProductTranslationDto;

  @ApiPropertyOptional({ type: ProductTranslationDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ProductTranslationDto)
  en?: ProductTranslationDto;
}

class ProductFieldsDto {
  @ApiPropertyOptional({ nullable: true, description: 'Merchant type ("T-shirt").' })
  @Transform(trimmed)
  @ValidateIf((dto: ProductFieldsDto) => isPresent(dto.typeName))
  @IsString()
  @MinLength(1)
  @MaxLength(NAME_MAX_LENGTH)
  typeName?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Transform(trimmed)
  @ValidateIf((dto: ProductFieldsDto) => isPresent(dto.brand))
  @IsString()
  @MinLength(1)
  @MaxLength(NAME_MAX_LENGTH)
  brand?: string | null;
}

export class CreateProductDto extends ProductFieldsDto {
  @ApiProperty({ type: CreateProductTranslationsDto })
  @IsObject()
  @ValidateNested()
  @Type(() => CreateProductTranslationsDto)
  translations: CreateProductTranslationsDto;
}

export class ProductCategoryDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id: string;

  @ApiProperty()
  @IsBoolean()
  isPrimary: boolean;
}

export class UpdateProductDto extends ProductFieldsDto {
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_TAGS)
  @Transform(({ value }: { value: unknown }) => (Array.isArray(value) ? value.map((tag: unknown) => (typeof tag === 'string' ? tag.trim() : tag)) : value))
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(TAG_MAX_LENGTH, { each: true })
  tags?: string[];

  @ApiPropertyOptional({ type: [ProductCategoryDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_CATEGORIES)
  @ValidateNested({ each: true })
  @Type(() => ProductCategoryDto)
  categories?: ProductCategoryDto[];

  @ApiPropertyOptional({ type: [String], description: `Up to ${MAX_RELATED_PRODUCTS} product ids, in display order.` })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_RELATED_PRODUCTS)
  @IsUUID('all', { each: true })
  related?: string[];
}

export class BulkIdsDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_BULK)
  @IsUUID('all', { each: true })
  ids: string[];
}

export class BulkStatusDto extends BulkIdsDto {
  @ApiProperty({ enum: PRODUCT_STATUSES })
  @IsIn(PRODUCT_STATUSES)
  status: ProductStatus;
}

export class ProductsQuery {
  @ApiPropertyOptional({ description: 'Title (any language), SKU or barcode.' })
  @IsOptional()
  @Transform(trimmed)
  @IsString()
  @MinLength(1)
  @MaxLength(QUERY_MAX_LENGTH)
  q?: string;

  @ApiPropertyOptional({ enum: PRODUCT_STATUSES })
  @IsOptional()
  @IsIn(PRODUCT_STATUSES)
  status?: ProductStatus;

  @ApiPropertyOptional({ format: 'uuid', description: 'Includes its sub-categories.' })
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(NAME_MAX_LENGTH)
  typeName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(NAME_MAX_LENGTH)
  brand?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(TAG_MAX_LENGTH)
  tag?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(MAX_PRICE)
  priceMin?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(MAX_PRICE)
  priceMax?: number;

  @ApiPropertyOptional({ enum: STOCK_FILTERS })
  @IsOptional()
  @IsIn(STOCK_FILTERS)
  stock?: StockFilter;

  @ApiPropertyOptional({ enum: PRODUCT_SORTS, default: 'updated' })
  @IsOptional()
  @IsIn(PRODUCT_SORTS)
  sort?: ProductSort;

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'desc' })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  order?: 'asc' | 'desc';

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE)
  page?: number;

  @ApiPropertyOptional({ default: DEFAULT_PAGE_SIZE })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  pageSize?: number;
}
