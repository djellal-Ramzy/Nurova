import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, Equals, IsArray, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength, ValidateIf } from 'class-validator';

const PUBLIC_ID_MAX_LENGTH = 255;
const ALT_MAX_LENGTH = 250;
const MAX_MEDIA = 50;

const isPresent = (value: unknown): boolean => value !== undefined && value !== null;

export class MediaSignatureDto {
  @ApiProperty({ enum: ['image', 'video'] })
  @IsIn(['image', 'video'])
  kind: 'image' | 'video';
}

export class AttachMediaDto {
  @ApiProperty({ description: 'The public id returned by POST /api/media/signatures.' })
  @IsString()
  @MinLength(1)
  @MaxLength(PUBLIC_ID_MAX_LENGTH)
  publicId: string;
}

export class MediaOrderDto {
  @ApiProperty({ type: [String], description: 'Every media id of the product, in the new order; the first is featured.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_MEDIA)
  @IsUUID('all', { each: true })
  ids: string[];
}

export class UpdateMediaDto {
  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((dto: UpdateMediaDto) => isPresent(dto.altAr))
  @IsString()
  @MaxLength(ALT_MAX_LENGTH)
  altAr?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((dto: UpdateMediaDto) => isPresent(dto.altFr))
  @IsString()
  @MaxLength(ALT_MAX_LENGTH)
  altFr?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((dto: UpdateMediaDto) => isPresent(dto.altEn))
  @IsString()
  @MaxLength(ALT_MAX_LENGTH)
  altEn?: string | null;

  @ApiPropertyOptional({ description: 'true moves it first: the product thumbnail.' })
  @IsOptional()
  @Equals(true)
  featured?: true;
}
