import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CONNECTION_MODES, DELIVERY_MODES, type ConnectionMode, type DeliveryMode } from '@nuvora/contracts';
import { ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID, MaxLength, Min, MinLength } from 'class-validator';

const MAX_LABEL_LENGTH = 80;

export class CreateShippingConnectionDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  providerId!: string;

  @ApiProperty({ maxLength: MAX_LABEL_LENGTH, example: 'Main depot' })
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_LABEL_LENGTH)
  label!: string;

  @ApiProperty({ enum: CONNECTION_MODES })
  @IsIn(CONNECTION_MODES)
  connectionMode!: ConnectionMode;

  @ApiPropertyOptional({ enum: DELIVERY_MODES, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsIn(DELIVERY_MODES, { each: true })
  enabledModes?: DeliveryMode[];

  @ApiPropertyOptional({ nullable: true, description: 'Wilaya parcels leave from (official code)' })
  @IsOptional()
  @IsInt()
  @Min(1)
  fromWilayaId?: number | null;

  @ApiPropertyOptional({ description: 'API connections only: values of the provider credential fields. Write-only.' })
  @IsOptional()
  @IsObject()
  credentials?: Record<string, unknown>;
}

export class UpdateShippingConnectionDto {
  @ApiPropertyOptional({ maxLength: MAX_LABEL_LENGTH })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_LABEL_LENGTH)
  label?: string;

  @ApiPropertyOptional({ enum: DELIVERY_MODES, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsIn(DELIVERY_MODES, { each: true })
  enabledModes?: DeliveryMode[];

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  fromWilayaId?: number | null;

  @ApiPropertyOptional({ description: 'false disables; true re-enables (API connections must be tested again)' })
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

export class RotateShippingCredentialsDto {
  @ApiProperty({ description: 'New values of the provider credential fields. Write-only.' })
  @IsObject()
  credentials!: Record<string, unknown>;
}
