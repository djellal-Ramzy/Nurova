import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CALL_OUTCOMES, CANCEL_REASONS, type AddOrderNoteRequest, type CallOutcome, type CancelReason, type RecordCallRequest } from '@nuvora/contracts';
import { IsIn, IsInt, IsISO8601, IsObject, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

const MAX_CALL_SECONDS = 7_200;
const MAX_NOTE_LENGTH = 2_000;

export class RecordCallDto implements RecordCallRequest {
  @ApiProperty({ enum: CALL_OUTCOMES })
  @IsIn(CALL_OUTCOMES)
  outcome!: CallOutcome;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_CALL_SECONDS)
  durationSec?: number;

  @ApiPropertyOptional({ description: 'Required for callback (ISO 8601)' })
  @IsOptional()
  @IsISO8601()
  callbackAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  changes?: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(MAX_NOTE_LENGTH)
  note?: string;

  @ApiPropertyOptional({ enum: CANCEL_REASONS, description: 'Required for cancelled' })
  @IsOptional()
  @IsIn(CANCEL_REASONS)
  cancelReason?: CancelReason;
}

export class AddOrderNoteDto implements AddOrderNoteRequest {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_NOTE_LENGTH)
  body!: string;
}
