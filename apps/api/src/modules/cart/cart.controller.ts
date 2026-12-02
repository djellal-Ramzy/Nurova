import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, UnauthorizedException } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import { AUTH_CSRF_HEADER, type CartView } from '@nuvora/contracts';
import type { Request, Response } from 'express';
import type { AuthenticatedCustomer } from '../../common/auth/authenticated-customer.js';
import { CurrentCustomer, CustomerAuthenticated, Public } from '../../common/auth/decorators.js';
import { LocaleQuery } from '../catalog-public/public-query.dto.js';
import { CustomerIdentityService } from '../customer-auth/customer-identity.service.js';
import { CartCookies } from './cart-cookies.js';
import { CartViewService } from './cart-view.service.js';
import { CartService, type CartOwner } from './cart.service.js';
import { AddCartItemDto, SetCartItemQuantityDto } from './cart.dto.js';

/**
 * The storefront cart. Public: a browser's cart lives behind its cookie;
 * with a customer access token (Authorization header) the account cart is
 * used instead. Every change needs the CSRF header; GET hands out the token.
 */
@ApiTags('cart (storefront)')
@Controller('cart')
export class CartController {
  constructor(
    private readonly carts: CartService,
    private readonly views: CartViewService,
    private readonly cookies: CartCookies,
    private readonly identity: CustomerIdentityService,
  ) {}

  @Get()
  @Public()
  async get(@Req() request: Request, @Res({ passthrough: true }) response: Response, @Query() query: LocaleQuery): Promise<CartView> {
    this.cookies.ensureCsrf(request, response);
    this.cookies.refreshToken(request, response);
    // Never cached: it is this browser's cart.
    response.setHeader('Cache-Control', 'no-store');
    return this.views.view(await this.carts.find(await this.owner(request)), query.locale ?? 'ar');
  }

  @Post('items')
  @Public()
  @ApiHeader({ name: AUTH_CSRF_HEADER, required: true })
  async add(@Req() request: Request, @Res({ passthrough: true }) response: Response, @Body() input: AddCartItemDto, @Query() query: LocaleQuery): Promise<CartView> {
    this.cookies.assertCsrf(request);
    const { cartId, newToken } = await this.carts.add(await this.owner(request), input.variantId, input.quantity);
    if (newToken) this.cookies.setToken(response, newToken);
    return this.views.view(cartId, query.locale ?? 'ar');
  }

  @Patch('items/:id')
  @Public()
  @ApiHeader({ name: AUTH_CSRF_HEADER, required: true })
  async setQuantity(
    @Req() request: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: SetCartItemQuantityDto,
    @Query() query: LocaleQuery,
  ): Promise<CartView> {
    this.cookies.assertCsrf(request);
    return this.views.view(await this.carts.setQuantity(await this.owner(request), id, input.quantity), query.locale ?? 'ar');
  }

  @Delete('items/:id')
  @Public()
  @ApiHeader({ name: AUTH_CSRF_HEADER, required: true })
  async remove(@Req() request: Request, @Param('id', ParseUUIDPipe) id: string, @Query() query: LocaleQuery): Promise<CartView> {
    this.cookies.assertCsrf(request);
    return this.views.view(await this.carts.remove(await this.owner(request), id), query.locale ?? 'ar');
  }

  /** Called by the web app when a customer session starts: the guest cart joins the account cart. */
  @Post('claim')
  @CustomerAuthenticated()
  @HttpCode(HttpStatus.OK)
  @ApiHeader({ name: AUTH_CSRF_HEADER, required: true })
  async claim(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Query() query: LocaleQuery,
  ): Promise<CartView> {
    this.cookies.assertCsrf(request);
    const cartId = await this.carts.claim(customer, this.cookies.readToken(request));
    this.cookies.clearToken(response);
    return this.views.view(cartId, query.locale ?? 'ar');
  }

  /**
   * A customer token that does not verify (usually expired) is refused with
   * 401, so the client refreshes it: it must never silently become a guest cart.
   */
  private async owner(request: Request): Promise<CartOwner> {
    const header = request.get('authorization');
    const customer = header ? await this.identity.fromAuthorization(header) : null;
    if (header && !customer) throw new UnauthorizedException({ message: 'Invalid or expired access token', code: 'invalid_token' });
    return { customer, token: this.cookies.readToken(request) };
  }
}
