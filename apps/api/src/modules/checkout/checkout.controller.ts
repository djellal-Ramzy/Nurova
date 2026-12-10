import { Body, Controller, HttpCode, HttpStatus, Post, Req, UnauthorizedException } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import { AUTH_CSRF_HEADER, type CheckoutQuote, type PlacedOrderResponse } from '@nuvora/contracts';
import type { Request } from 'express';
import { AuthRateLimited, Public } from '../../common/auth/decorators.js';
import { browserScopeOf, CartCookies } from '../cart/cart-cookies.js';
import type { CartOwner } from '../cart/cart.service.js';
import { CustomerIdentityService } from '../customer-auth/customer-identity.service.js';
import { CheckoutQuoteDto, PlaceOrderDto } from './checkout.dto.js';
import { CheckoutService } from './checkout.service.js';

/**
 * Storefront checkout (spec §9). Public, like the cart: a guest checks out
 * with the browser's cart cookie, a signed-in customer with their access
 * token (the order is then linked to their account). Placing an order needs
 * the cart CSRF header and an Idempotency-Key; replays return the stored
 * response for 24 h (same key, other body: 422; still running: 409).
 */
@ApiTags('checkout (storefront)')
@Controller('checkout')
export class CheckoutController {
  constructor(
    private readonly checkout: CheckoutService,
    private readonly cookies: CartCookies,
    private readonly identity: CustomerIdentityService,
  ) {}

  @Post('quote')
  @Public()
  @HttpCode(HttpStatus.OK)
  async quote(@Req() request: Request, @Body() input: CheckoutQuoteDto): Promise<CheckoutQuote> {
    return this.checkout.quote(input, await this.owner(request), request.ip ?? null);
  }

  @Post('orders')
  @Public()
  @AuthRateLimited()
  @Idempotent({ required: true, scope: (target: Request) => browserScopeOf(target) ?? null })
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'A new random key per attempt' })
  @ApiHeader({ name: AUTH_CSRF_HEADER, required: true })
  async place(@Req() request: Request, @Body() input: PlaceOrderDto): Promise<PlacedOrderResponse> {
    this.cookies.assertCsrf(request);
    const owner = await this.owner(request);
    return this.checkout.place(input, owner, {
      actor: { type: 'customer', customerAccountId: owner.customer?.id ?? null },
      ipAddress: request.ip ?? null,
      userAgent: request.get('user-agent') ?? null,
    });
  }

  /** As in the cart: an access token that does not verify is a 401, never a silent guest checkout. */
  private async owner(request: Request): Promise<CartOwner> {
    const header = request.get('authorization');
    const customer = header ? await this.identity.fromAuthorization(header) : null;
    if (header && !customer) throw new UnauthorizedException({ message: 'Invalid or expired access token', code: 'invalid_token' });
    return { customer, token: this.cookies.readToken(request) };
  }
}
