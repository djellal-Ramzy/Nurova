import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiPropertyOptional, ApiProperty, ApiTags } from '@nestjs/swagger';
import { MAPPING_STATUSES, type MappingStatus, type ShippingMappingsPage, type ShippingMappingView, type SyncRunsResponse } from '@nuvora/contracts';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, Min } from 'class-validator';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { CurrentUser, RequestMeta, RequirePermissions, type RequestMetadata } from '../../../common/auth/decorators.js';
import { LocationMappingsService } from './location-mappings.service.js';
import { LocationSyncService } from './location-sync.service.js';

export class MappingsQuery {
  @ApiPropertyOptional({ enum: MAPPING_STATUSES })
  @IsOptional()
  @IsIn(MAPPING_STATUSES)
  status?: MappingStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  wilayaId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;
}

export class MappingDecisionDto {
  @ApiProperty({ enum: ['confirmed', 'rejected'] })
  @IsIn(['confirmed', 'rejected'])
  status!: 'confirmed' | 'rejected';

  @ApiPropertyOptional({ description: 'Correct the wilaya (official code)' })
  @IsOptional()
  @IsInt()
  @Min(1)
  wilayaId?: number;

  @ApiPropertyOptional({ nullable: true, description: 'Correct the commune; null for the whole wilaya' })
  @IsOptional()
  @IsInt()
  @Min(1)
  communeId?: number | null;
}

export class ManualCoverageDto {
  @ApiProperty()
  @IsInt()
  @Min(1)
  wilayaId!: number;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  communeId?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  supportsHome?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  supportsStopDesk?: boolean;
}

/** Provider locations, coverage and synchronisation history of a connection. */
@ApiTags('shipping')
@ApiBearerAuth()
@Controller('shipping')
export class ShippingLocationsController {
  constructor(
    private readonly sync: LocationSyncService,
    private readonly mappings: LocationMappingsService,
  ) {}

  @Post('connections/:id/sync-locations')
  @HttpCode(HttpStatus.ACCEPTED)
  @RequirePermissions('shipping.manage')
  async startSync(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<{ runId: string }> {
    return this.sync.start(id, 'manual', { actorId: user.id, ipAddress: meta.ipAddress });
  }

  @Get('connections/:id/mappings')
  @RequirePermissions('shipping.read')
  async list(@Param('id', ParseUUIDPipe) id: string, @Query() query: MappingsQuery): Promise<ShippingMappingsPage> {
    return this.mappings.list(id, query);
  }

  @Post('connections/:id/mappings')
  @RequirePermissions('shipping.manage')
  async addCoverage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: ManualCoverageDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<ShippingMappingView> {
    return this.mappings.addCoverage(id, input, { actorId: user.id, ipAddress: meta.ipAddress });
  }

  @Patch('mappings/:mappingId')
  @RequirePermissions('shipping.manage')
  async decide(
    @Param('mappingId', ParseUUIDPipe) mappingId: string,
    @Body() input: MappingDecisionDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<ShippingMappingView> {
    return this.mappings.decide(mappingId, input, { actorId: user.id, ipAddress: meta.ipAddress });
  }

  @Get('connections/:id/sync-runs')
  @RequirePermissions('shipping.read')
  async syncRuns(@Param('id', ParseUUIDPipe) id: string): Promise<SyncRunsResponse> {
    return this.mappings.syncRuns(id);
  }
}
