import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SLUG_MAX_LENGTH, SLUG_PATTERN } from '@nuvora/validation';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

const NAME_MAX_LENGTH = 120;
const DESCRIPTION_MAX_LENGTH = 5_000;
const SEO_TITLE_MAX_LENGTH = 120;
const SEO_DESCRIPTION_MAX_LENGTH = 320;
const IMAGE_URL_MAX_LENGTH = 500;
const MAX_POSITION = 100_000;
const MAX_CATEGORY_ATTRIBUTES = 100;

export class CategoryTranslationDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(NAME_MAX_LENGTH)
  name: string;

  @ApiProperty({ description: 'Lowercase Latin letters, digits and single hyphens.' })
  @IsString()
  @MaxLength(SLUG_MAX_LENGTH)
  @Matches(SLUG_PATTERN)
  slug: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(DESCRIPTION_MAX_LENGTH)
  description?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(SEO_TITLE_MAX_LENGTH)
  seoTitle?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(SEO_DESCRIPTION_MAX_LENGTH)
  seoDescription?: string | null;
}

const isPresent = (value: unknown): boolean => value !== undefined && value !== null;

export class CreateCategoryTranslationsDto {
  @ApiProperty({ type: CategoryTranslationDto })
  @IsObject()
  @ValidateNested()
  @Type(() => CategoryTranslationDto)
  ar: CategoryTranslationDto;

  @ApiPropertyOptional({ type: CategoryTranslationDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => CategoryTranslationDto)
  fr?: CategoryTranslationDto;

  @ApiPropertyOptional({ type: CategoryTranslationDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => CategoryTranslationDto)
  en?: CategoryTranslationDto;
}

/** Arabic can be replaced but never removed; null removes French or English. */
export class UpdateCategoryTranslationsDto {
  @ApiPropertyOptional({ type: CategoryTranslationDto })
  @ValidateIf((dto: UpdateCategoryTranslationsDto) => dto.ar !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => CategoryTranslationDto)
  ar?: CategoryTranslationDto;

  @ApiPropertyOptional({ type: CategoryTranslationDto, nullable: true })
  @ValidateIf((dto: UpdateCategoryTranslationsDto) => isPresent(dto.fr))
  @ValidateNested()
  @Type(() => CategoryTranslationDto)
  fr?: CategoryTranslationDto | null;

  @ApiPropertyOptional({ type: CategoryTranslationDto, nullable: true })
  @ValidateIf((dto: UpdateCategoryTranslationsDto) => isPresent(dto.en))
  @ValidateNested()
  @Type(() => CategoryTranslationDto)
  en?: CategoryTranslationDto | null;
}

class CategoryFieldsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_POSITION)
  position?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((dto: CategoryFieldsDto) => isPresent(dto.imageUrl))
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(IMAGE_URL_MAX_LENGTH)
  imageUrl?: string | null;
}

export class CreateCategoryDto extends CategoryFieldsDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  parentId?: string;

  @ApiProperty({ type: CreateCategoryTranslationsDto })
  @IsObject()
  @ValidateNested()
  @Type(() => CreateCategoryTranslationsDto)
  translations: CreateCategoryTranslationsDto;
}

export class UpdateCategoryDto extends CategoryFieldsDto {
  @ApiPropertyOptional({ type: UpdateCategoryTranslationsDto })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => UpdateCategoryTranslationsDto)
  translations?: UpdateCategoryTranslationsDto;
}

export class MoveCategoryDto {
  @ApiProperty({ format: 'uuid', nullable: true, description: 'null makes it a top-level category.' })
  @ValidateIf((dto: MoveCategoryDto) => dto.parentId !== null)
  @IsUUID()
  parentId: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_POSITION)
  position?: number;
}

export class DeleteCategoryQuery {
  @ApiPropertyOptional({ description: 'Re-parent children and unlink products instead of refusing.' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value === true || value === 'true')
  @IsBoolean()
  force?: boolean;
}

export class CategoryAttributeItemDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  attributeId: string;

  @ApiProperty()
  @IsBoolean()
  isRequired: boolean;

  @ApiProperty()
  @IsInt()
  @Min(0)
  @Max(MAX_POSITION)
  position: number;
}

export class CategoryAttributesDto {
  @ApiProperty({ type: [CategoryAttributeItemDto] })
  @IsArray()
  @ArrayMaxSize(MAX_CATEGORY_ATTRIBUTES)
  @ValidateNested({ each: true })
  @Type(() => CategoryAttributeItemDto)
  items: CategoryAttributeItemDto[];
}
