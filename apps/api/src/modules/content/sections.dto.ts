import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsISO8601, IsObject, IsOptional, IsString, IsUUID, MaxLength, ValidateIf, ValidateNested } from 'class-validator';

const KIND_MAX_LENGTH = 40;
const MAX_SECTIONS = 50;

export class CreateSectionDto {
  @ApiProperty({ description: 'hero | collections | categories | new_arrivals | steps | promises | help_cta | banner' })
  @IsString()
  @MaxLength(KIND_MAX_LENGTH)
  kind: string;

  @ApiProperty({ description: 'The section content; its shape depends on the kind (validated server-side).' })
  @IsObject()
  config: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsISO8601()
  startsAt?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsISO8601()
  endsAt?: string;
}

export class UpdateSectionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  config?: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ nullable: true, description: 'null clears the start.' })
  @ValidateIf((_, value: unknown) => value !== undefined && value !== null)
  @IsISO8601()
  startsAt?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'null clears the end.' })
  @ValidateIf((_, value: unknown) => value !== undefined && value !== null)
  @IsISO8601()
  endsAt?: string | null;
}

export class SectionOrderDto {
  @ApiProperty({ type: [String], description: 'Every section id, in the new order.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_SECTIONS)
  @IsUUID('all', { each: true })
  ids: string[];
}

export class BulkSectionsDto {
  @ApiProperty({ type: [CreateSectionDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_SECTIONS)
  @ValidateNested({ each: true })
  @Type(() => CreateSectionDto)
  sections: CreateSectionDto[];
}
