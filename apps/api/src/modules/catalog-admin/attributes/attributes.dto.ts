import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ATTRIBUTE_KINDS, type AttributeKind } from '@nuvora/contracts';
import { ATTRIBUTE_CODE_PATTERN } from '@nuvora/validation';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';

const LABEL_MAX_LENGTH = 100;
const UNIT_MAX_LENGTH = 20;
const MAX_POSITION = 100_000;
const MAX_OPTIONS = 200;

const isPresent = (value: unknown): boolean => value !== undefined && value !== null;

/** French and English labels: optional, null clears them. */
class OptionalLabelsDto {
  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((dto: OptionalLabelsDto) => isPresent(dto.labelFr))
  @IsString()
  @MinLength(1)
  @MaxLength(LABEL_MAX_LENGTH)
  labelFr?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((dto: OptionalLabelsDto) => isPresent(dto.labelEn))
  @IsString()
  @MinLength(1)
  @MaxLength(LABEL_MAX_LENGTH)
  labelEn?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_POSITION)
  position?: number;
}

const OptionalArabicLabel = (): PropertyDecorator => (target, key) => {
  ValidateIf((dto: { labelAr?: unknown }) => dto.labelAr !== undefined)(target, key);
  IsString()(target, key);
  MinLength(1)(target, key);
  MaxLength(LABEL_MAX_LENGTH)(target, key);
};

const RequiredArabicLabel = (): PropertyDecorator => (target, key) => {
  IsString()(target, key);
  MinLength(1)(target, key);
  MaxLength(LABEL_MAX_LENGTH)(target, key);
};

export class UpdateAttributeOptionDto extends OptionalLabelsDto {
  @ApiPropertyOptional()
  @OptionalArabicLabel()
  labelAr?: string;
}

export class CreateAttributeOptionDto extends OptionalLabelsDto {
  @ApiProperty({ description: 'Technical key, unique within the attribute.' })
  @IsString()
  @Matches(ATTRIBUTE_CODE_PATTERN)
  code: string;

  @ApiProperty()
  @RequiredArabicLabel()
  labelAr: string;
}

/** Fields that stay editable after creation (code and kind are fixed). */
class AttributeFlagsDto extends OptionalLabelsDto {
  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((dto: AttributeFlagsDto) => isPresent(dto.unit))
  @IsString()
  @MaxLength(UNIT_MAX_LENGTH)
  unit?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  filterable?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateAttributeDto extends AttributeFlagsDto {
  @ApiPropertyOptional()
  @OptionalArabicLabel()
  labelAr?: string;
}

export class CreateAttributeDto extends AttributeFlagsDto {
  @ApiProperty({ description: 'Technical key, unique (screen_size).' })
  @IsString()
  @Matches(ATTRIBUTE_CODE_PATTERN)
  code: string;

  @ApiProperty({ enum: ATTRIBUTE_KINDS })
  @IsIn(ATTRIBUTE_KINDS)
  kind: AttributeKind;

  @ApiProperty()
  @RequiredArabicLabel()
  labelAr: string;

  @ApiPropertyOptional({ type: [CreateAttributeOptionDto], description: 'Only for select and multiselect.' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_OPTIONS)
  @ValidateNested({ each: true })
  @Type(() => CreateAttributeOptionDto)
  options?: CreateAttributeOptionDto[];
}
