import { Body, Controller, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { OrderTrackingView } from '@nuvora/contracts';
import type { Request } from 'express';
import { AuthRateLimited, Public } from '../../common/auth/decorators.js';
import { TrackOrderDto } from './order-access.dto.js';
import { OrderTrackingService } from './order-tracking.service.js';

/**
 * Public order tracking (spec §13): order number + phone → a limited view.
 * Unknown order and wrong phone answer the same 404; too many failures 429.
 */
@ApiTags('orders (customer)')
@Controller('track')
export class OrderTrackingController {
  constructor(private readonly tracking: OrderTrackingService) {}

  @Post()
  @Public()
  @AuthRateLimited()
  @HttpCode(HttpStatus.OK)
  async track(@Req() request: Request, @Body() input: TrackOrderDto): Promise<OrderTrackingView> {
    return this.tracking.track(input.orderNumber.trim().toUpperCase(), input.phone, request.ip ?? null);
  }
}
