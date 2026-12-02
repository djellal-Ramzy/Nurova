import { Body, Controller, Get, Headers, HttpCode, HttpStatus, NotFoundException, Param, Post } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import { ORDER_TOKEN_HEADER, type OrderPublicView } from '@nuvora/contracts';
import { AuthRateLimited, Public } from '../../common/auth/decorators.js';
import { CancelOrderDto, OrderNumberPipe } from './order-access.dto.js';
import { OrderAccessService, type OrderOwner } from './order-access.service.js';

/** A missing token is answered like a wrong one. */
const ownerOf = (token: string | undefined): OrderOwner => {
  if (!token) throw new NotFoundException({ message: 'Order not found', code: 'order_not_found' });
  return { type: 'token', token };
};

/**
 * Guest access to one order (spec §13): the order's access token, handed out
 * once when it was placed, travels in the x-order-token header (the web keeps
 * it in an httpOnly cookie and calls this from its server). Unknown order,
 * wrong token or no token: the same 404.
 */
@ApiTags('orders (customer)')
@ApiHeader({ name: ORDER_TOKEN_HEADER, required: true })
@Controller('order-access')
export class OrderAccessController {
  constructor(private readonly access: OrderAccessService) {}

  @Get(':orderNumber')
  @Public()
  @AuthRateLimited()
  async view(@Param('orderNumber', OrderNumberPipe) orderNumber: string, @Headers(ORDER_TOKEN_HEADER) token: string | undefined): Promise<OrderPublicView> {
    return this.access.view(orderNumber, ownerOf(token));
  }

  @Post(':orderNumber/cancel')
  @Public()
  @AuthRateLimited()
  @HttpCode(HttpStatus.OK)
  async cancel(
    @Param('orderNumber', OrderNumberPipe) orderNumber: string,
    @Headers(ORDER_TOKEN_HEADER) token: string | undefined,
    @Body() input: CancelOrderDto,
  ): Promise<OrderPublicView> {
    return this.access.cancel(orderNumber, ownerOf(token), input.reason);
  }
}
