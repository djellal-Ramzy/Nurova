import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

const MAX_QUERY_LENGTH = 100;
const MAX_PAGE = 1000;

export class CustomerAccountsQuery {
  @ApiPropertyOptional({ description: 'Part of the e-mail or the name, any case.' })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_QUERY_LENGTH)
  q?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE)
  page?: number;
}

export class CustomerAccountStatusDto {
  @ApiProperty()
  @IsBoolean()
  isActive: boolean;
}
