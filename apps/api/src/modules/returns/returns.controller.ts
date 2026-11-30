import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import {
  CUSTOMER_RETURN_REASONS,
  RETURN_CONDITIONS,
  RETURN_STATUSES,
  type CreateReturnRequest,
  type CustomerReturnReason,
  type InspectReturnRequest,
  type ReturnCondition,
  type ReturnListQuery,
  type ReturnsPage,
  type ReturnStatus,
  type ReturnView,
} from '@nuvora/contracts';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min, ValidateNested } from 'class-validator';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { CurrentUser, RequestMeta, RequirePermissions, type RequestMetadata } from '../../common/auth/decorators.js';
import { ReturnsService, type ReturnStaff } from './returns.service.js';

const NOTE_MAX_LENGTH = 1000;
const MAX_LINES = 100;
const LIST_STATUSES = [...RETURN_STATUSES, 'open'] as const;

class ReturnLineDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  orderItemId!: string;

  @ApiProperty({ minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantity!: number;
}

class CreateReturnDto implements CreateReturnRequest {
  @ApiPropertyOptional({ type: [ReturnLineDto], description: 'Customer returns only; a parcel coming back brings every shipped line.' })
  @IsOptional()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => ReturnLineDto)
  items?: ReturnLineDto[];

  @ApiPropertyOptional({ enum: CUSTOMER_RETURN_REASONS, description: 'Required for a customer return.' })
  @IsOptional()
  @IsIn(CUSTOMER_RETURN_REASONS)
  reason?: CustomerReturnReason;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(NOTE_MAX_LENGTH)
  note?: string;
}

class InspectionLineDto {
  @ApiProperty({ format: 'uuid', description: 'A line of the return.' })
  @IsUUID()
  id!: string;

  @ApiProperty({ enum: RETURN_CONDITIONS })
  @IsIn(RETURN_CONDITIONS)
  condition!: ReturnCondition;
}

class InspectReturnDto implements InspectReturnRequest {
  @ApiProperty({ type: [InspectionLineDto] })
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => InspectionLineDto)
  items!: InspectionLineDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(NOTE_MAX_LENGTH)
  note?: string;
}

class ReturnListQueryDto implements ReturnListQuery {
  @ApiPropertyOptional({ enum: LIST_STATUSES, description: '"open": still waiting for staff.' })
  @IsOptional()
  @IsIn(LIST_STATUSES)
  status?: ReturnStatus | 'open';

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  orderId?: string;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;
}

const staffOf = (user: AuthenticatedUser, meta: RequestMetadata): ReturnStaff => ({ id: user.id, permissions: user.permissions, ipAddress: meta.ipAddress });

/**
 * Returns (spec §11). Reading: orders.read. Creating, receiving and
 * inspecting: orders.write. Approving (the step that moves stock):
 * inventory.adjust.
 */
@ApiTags('returns')
@ApiBearerAuth()
@Controller()
export class ReturnsController {
  constructor(private readonly returns: ReturnsService) {}

  @Get('returns')
  @RequirePermissions('orders.read')
  async list(@Query() query: ReturnListQueryDto): Promise<ReturnsPage> {
    return this.returns.list(query);
  }

  @Get('returns/:id')
  @RequirePermissions('orders.read')
  async view(@Param('id', ParseUUIDPipe) id: string): Promise<ReturnView> {
    return this.returns.view(id);
  }

  @Post('orders/:id/returns')
  @RequirePermissions('orders.write')
  async create(@Param('id', ParseUUIDPipe) orderId: string, @Body() input: CreateReturnDto, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<ReturnView> {
    return this.returns.create(orderId, input, staffOf(user, meta));
  }

  @Post('returns/:id/receive')
  @RequirePermissions('orders.write')
  @HttpCode(HttpStatus.OK)
  async receive(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<ReturnView> {
    return this.returns.receive(id, staffOf(user, meta));
  }

  @Post('returns/:id/inspect')
  @RequirePermissions('orders.write')
  @HttpCode(HttpStatus.OK)
  async inspect(@Param('id', ParseUUIDPipe) id: string, @Body() input: InspectReturnDto, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<ReturnView> {
    return this.returns.inspect(id, input, staffOf(user, meta));
  }

  @Post('returns/:id/approve')
  @RequirePermissions('inventory.adjust')
  @HttpCode(HttpStatus.OK)
  async approve(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<ReturnView> {
    return this.returns.approve(id, staffOf(user, meta));
  }
}
