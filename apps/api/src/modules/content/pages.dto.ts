import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PAGE_LIMITS } from '@nuvora/validation';
import { Type } from 'class-transformer';
import { IsBoolean, IsObject, IsOptional, IsString, MaxLength, MinLength, ValidateNested } from 'class-validator';

export class PageTranslationDto {
  @ApiProperty({ maxLength: PAGE_LIMITS.title })
  @IsString()
  @MinLength(1)
  @MaxLength(PAGE_LIMITS.title)
  title: string;

  @ApiProperty({ maxLength: PAGE_LIMITS.body, description: 'Markdown.' })
  @IsString()
  @MinLength(1)
  @MaxLength(PAGE_LIMITS.body)
  body: string;

  @ApiPropertyOptional({ maxLength: PAGE_LIMITS.seoTitle })
  @IsOptional()
  @IsString()
  @MaxLength(PAGE_LIMITS.seoTitle)
  seoTitle?: string;

  @ApiPropertyOptional({ maxLength: PAGE_LIMITS.seoDescription })
  @IsOptional()
  @IsString()
  @MaxLength(PAGE_LIMITS.seoDescription)
  seoDescription?: string;
}

/** The languages a page may be written in; a language left out is removed. */
export class PageTranslationsDto {
  @ApiPropertyOptional({ type: PageTranslationDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => PageTranslationDto)
  ar?: PageTranslationDto;

  @ApiPropertyOptional({ type: PageTranslationDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => PageTranslationDto)
  fr?: PageTranslationDto;

  @ApiPropertyOptional({ type: PageTranslationDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => PageTranslationDto)
  en?: PageTranslationDto;
}

export class SavePageDto {
  @ApiProperty()
  @IsBoolean()
  isActive: boolean;

  @ApiProperty({ type: PageTranslationsDto })
  @IsObject()
  @ValidateNested()
  @Type(() => PageTranslationsDto)
  translations: PageTranslationsDto;
}
