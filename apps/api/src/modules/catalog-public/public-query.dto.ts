import { ApiPropertyOptional } from '@nestjs/swagger';
import { PUBLIC_PRODUCT_SORTS, type PublicProductSort } from '@nuvora/contracts';
import { CONTENT_LOCALES, SLUG_MAX_LENGTH, type ContentLocale } from '@nuvora/validation';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

const QUERY_MAX_LENGTH = 100;
const MAX_PAGE = 1_000;
const MAX_PAGE_SIZE = 48;
export const DEFAULT_PUBLIC_PAGE_SIZE = 24;
const MAX_PRICE = 99_999_999;
const MAX_FILTERS = 20;
const MAX_IDS = 24;

// One attribute filter "code:value": an attribute code, a colon, an option code (or true/false for yes/no attributes).
// Matches "material:cotton", "washable:true"; rejects "material", "Material:cotton", "material:".
// https://regex101.com/?flavor=javascript&regex=%5E%5Ba-z%5D%5Ba-z0-9_%5D%7B0%2C49%7D%3A%5Ba-z0-9_%5D%7B1%2C50%7D%24&flags=gm&testString=material%3Acotton%0Awashable%3Atrue%0Amaterial%0AMaterial%3Acotton%0Amaterial%3A
const FILTER_PATTERN = /^[a-z][a-z0-9_]{0,49}:[a-z0-9_]{1,50}$/;

// One variant-option filter "name:value": a name without a colon, a colon, a value; case and spaces are ignored when matching.
// Matches "size:m", "Color:Noir"; rejects "size", ":m".
// https://regex101.com/?flavor=javascript&regex=%5E%5B%5E%3A%5D%7B1%2C50%7D%3A.%7B1%2C50%7D%24&flags=gm&testString=size%3Am%0AColor%3ANoir%0Asize%0A%3Am
const OPTION_PATTERN = /^[^:]{1,50}:.{1,50}$/;

const toArray = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? [value] : value);
const toBoolean = ({ value }: { value: unknown }): unknown => value === true || value === 'true';

export class LocaleQuery {
  @ApiPropertyOptional({ enum: CONTENT_LOCALES, default: 'ar' })
  @IsOptional()
  @IsIn(CONTENT_LOCALES)
  locale?: ContentLocale;
}

/** The filters of the product list, shared with the filter counts. */
export class PublicFilterQuery extends LocaleQuery {
  @ApiPropertyOptional({ description: 'Words of the title or description, any language.' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(QUERY_MAX_LENGTH)
  q?: string;

  @ApiPropertyOptional({ description: 'Category slug (any language); its sub-categories are included.' })
  @IsOptional()
  @IsString()
  @MaxLength(SLUG_MAX_LENGTH)
  category?: string;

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

  @ApiPropertyOptional({ description: 'Only products that can be bought now.' })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  inStock?: boolean;

  @ApiPropertyOptional({ description: 'Only products a live campaign covers (its slug); an unknown or ended campaign lists nothing.' })
  @IsOptional()
  @IsString()
  @MaxLength(SLUG_MAX_LENGTH)
  campaign?: string;

  @ApiPropertyOptional({ description: 'Only products in a live campaign or marked down (compare-at price above the price).' })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  onSale?: boolean;

  @ApiPropertyOptional({ type: [String], description: 'Repeatable "attribute:value" (e.g. material:cotton); values of one attribute are alternatives.' })
  @IsOptional()
  @Transform(toArray)
  @IsArray()
  @ArrayMaxSize(MAX_FILTERS)
  @Matches(FILTER_PATTERN, { each: true })
  filter?: string[];

  @ApiPropertyOptional({ type: [String], description: 'Repeatable "option:value" of a variant option (e.g. size:m); values of one option are alternatives, all chosen options sit on one variant.' })
  @IsOptional()
  @Transform(toArray)
  @IsArray()
  @ArrayMaxSize(MAX_FILTERS)
  @Matches(OPTION_PATTERN, { each: true })
  option?: string[];
}

export class PublicProductsQuery extends PublicFilterQuery {
  @ApiPropertyOptional({ type: [String], description: 'Only these products (repeatable); without sort they come in the order given.' })
  @IsOptional()
  @Transform(toArray)
  @IsArray()
  @ArrayMaxSize(MAX_IDS)
  @IsUUID('all', { each: true })
  ids?: string[];

  @ApiPropertyOptional({ enum: PUBLIC_PRODUCT_SORTS, default: 'newest' })
  @IsOptional()
  @IsIn(PUBLIC_PRODUCT_SORTS)
  sort?: PublicProductSort;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE)
  page?: number;

  @ApiPropertyOptional({ default: DEFAULT_PUBLIC_PAGE_SIZE })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  pageSize?: number;
}
