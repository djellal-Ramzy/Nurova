import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { CANCEL_REASONS, type BulkShipmentResult, type CancelShipmentRequest, type ReconcileShipmentRequest, type ShipmentLabelLink, type ShipmentView } from '@nuvora/contracts';
import { ArrayMaxSize, ArrayMinSize, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength, ValidateIf } from 'class-validator';
import type { Response } from 'express';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { CurrentUser, RequestMeta, RequirePermissions, type RequestMetadata } from '../../common/auth/decorators.js';
import { ShipmentsService, type ShipmentStaff } from './shipments.service.js';

const MAX_BULK = 100;
const TRACKING_MAX_LENGTH = 80;
const COMMENT_MAX_LENGTH = 500;
const RECONCILE_ACTIONS = ['lookup', 'found', 'not_created'] as const;

class BulkShipmentsDto {
  @ApiProperty({ type: [String], format: 'uuid' })
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_BULK)
  @IsUUID('all', { each: true })
  orderIds!: string[];
}

class CancelShipmentDto implements CancelShipmentRequest {
  @ApiProperty({ enum: CANCEL_REASONS, description: 'Why the order is cancelled (applied when the order was ready to ship).' })
  @IsIn(CANCEL_REASONS)
  reasonCode!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(COMMENT_MAX_LENGTH)
  comment?: string;
}

class ReconcileShipmentDto {
  @ApiProperty({ enum: RECONCILE_ACTIONS })
  @IsIn(RECONCILE_ACTIONS)
  action!: ReconcileShipmentRequest['action'];

  @ApiPropertyOptional({ description: 'Required with "found".' })
  @ValidateIf((dto: ReconcileShipmentDto) => dto.action === 'found')
  @IsString()
  @MinLength(1)
  @MaxLength(TRACKING_MAX_LENGTH)
  trackingNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(TRACKING_MAX_LENGTH)
  externalId?: string;
}

const staffOf = (user: AuthenticatedUser, meta: RequestMetadata): ShipmentStaff => ({ id: user.id, permissions: user.permissions, ipAddress: meta.ipAddress });

const reconcileRequestOf = (dto: ReconcileShipmentDto): ReconcileShipmentRequest =>
  dto.action === 'found' ? { action: 'found', trackingNumber: dto.trackingNumber ?? '', ...(dto.externalId ? { externalId: dto.externalId } : {}) } : { action: dto.action };

/**
 * Shipments at a carrier through its API (spec §8.5). Requesting, cancelling
 * and reconciling need shipping.manage (cancelling a ready-to-ship order also
 * orders.cancel, checked by the state machine); reading needs shipping.read.
 */
@ApiTags('shipments (staff)')
@ApiBearerAuth()
@Controller()
export class ShipmentsController {
  constructor(private readonly shipments: ShipmentsService) {}

  /** 201 with the pending shipment; the provider is called in the background. */
  @Post('orders/:id/shipments')
  @RequirePermissions('shipping.manage')
  async request(@Param('id', ParseUUIDPipe) orderId: string, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<ShipmentView> {
    return this.shipments.request(orderId, staffOf(user, meta));
  }

  @Post('shipments/bulk')
  @RequirePermissions('shipping.manage')
  @HttpCode(HttpStatus.OK)
  async requestMany(@Body() input: BulkShipmentsDto, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<BulkShipmentResult[]> {
    return this.shipments.requestMany(input.orderIds, staffOf(user, meta));
  }

  @Get('shipments/:id')
  @RequirePermissions('shipping.read')
  async view(@Param('id', ParseUUIDPipe) id: string): Promise<ShipmentView> {
    return this.shipments.view(id);
  }

  /** A link to the provider's PDF, or the PDF itself; 409 unsupported when the provider offers no labels. */
  @Get('shipments/:id/label')
  @RequirePermissions('shipping.read')
  async label(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) response: Response): Promise<ShipmentLabelLink | Buffer> {
    const label = await this.shipments.label(id);
    if (label.kind === 'pdf_url') return { url: label.url };
    response.setHeader('Content-Type', 'application/pdf');
    response.setHeader('Content-Disposition', `inline; filename="label-${id}.pdf"`);
    return label.bytes;
  }

  @Post('shipments/:id/cancel')
  @RequirePermissions('shipping.manage')
  @HttpCode(HttpStatus.OK)
  async cancel(@Param('id', ParseUUIDPipe) id: string, @Body() input: CancelShipmentDto, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<ShipmentView> {
    return this.shipments.cancel(id, input, staffOf(user, meta));
  }

  @Post('shipments/:id/reconcile')
  @RequirePermissions('shipping.manage')
  @HttpCode(HttpStatus.OK)
  async reconcile(@Param('id', ParseUUIDPipe) id: string, @Body() input: ReconcileShipmentDto, @CurrentUser() user: AuthenticatedUser, @RequestMeta() meta: RequestMetadata): Promise<ShipmentView> {
    return this.shipments.reconcile(id, reconcileRequestOf(input), staffOf(user, meta));
  }
}
