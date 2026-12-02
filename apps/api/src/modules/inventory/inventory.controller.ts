import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { InventoryLevel, StockMovementsPage } from '@nuvora/contracts';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { CurrentUser, RequirePermissions } from '../../common/auth/decorators.js';
import { LowStockThresholdDto, StockAdjustmentDto, StockMovementsQuery } from './dto/inventory.dto.js';
import { InventoryService, type StockAdjustment } from './inventory.service.js';

/** Exactly one of delta and setTo; class-validator checks each field alone. */
const toAdjustment = (dto: StockAdjustmentDto, actorId: string): StockAdjustment => {
  const base = { variantId: dto.variantId, reason: dto.reason, note: dto.note ?? null, actorId };
  if (dto.delta !== undefined && dto.setTo === undefined) return { ...base, delta: dto.delta };
  if (dto.setTo !== undefined && dto.delta === undefined) return { ...base, setTo: dto.setTo };
  throw new BadRequestException({ message: 'Give either delta or setTo', code: 'delta_or_set_to' });
};

@ApiTags('inventory')
@ApiBearerAuth()
@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Post('adjustments')
  @RequirePermissions('inventory.adjust')
  async adjust(@CurrentUser() actor: AuthenticatedUser, @Body() input: StockAdjustmentDto): Promise<InventoryLevel> {
    return this.inventory.adjust(toAdjustment(input, actor.id));
  }

  @Get('movements')
  @RequirePermissions('inventory.read')
  async movements(@Query() query: StockMovementsQuery): Promise<StockMovementsPage> {
    return this.inventory.movements(query.variantId, query.page ?? 1);
  }

  @Patch('items/:variantId')
  @RequirePermissions('inventory.adjust')
  async setThreshold(@Param('variantId', ParseUUIDPipe) variantId: string, @Body() input: LowStockThresholdDto): Promise<InventoryLevel> {
    return this.inventory.setLowStockThreshold(variantId, input.lowStockThreshold);
  }
}
