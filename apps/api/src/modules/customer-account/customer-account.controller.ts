import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { AccountAddressResponse, CustomerOrdersPage, CustomerProfileResponse, OrderPublicView } from '@nuvora/contracts';
import type { AuthenticatedCustomer } from '../../common/auth/authenticated-customer.js';
import {
  AllowDuringOnboarding,
  CurrentCustomer,
  CustomerAuthenticated,
  RequestMeta,
  type RequestMetadata,
} from '../../common/auth/decorators.js';
import { CancelOrderDto, OrderAccessService, OrderNumberPipe } from '../orders/index.js';
import { CustomerAccountService } from './customer-account.service.js';
import {
  AccountAddressDto,
  DeleteAccountDto,
  MarketingConsentDto,
  OnboardingDto,
  OrdersPageQuery,
  UpdateAccountAddressDto,
  UpdateCustomerProfileDto,
} from './dto/customer-account.dto.js';

@ApiTags('customer')
@Controller('customer/me')
@CustomerAuthenticated()
export class CustomerAccountController {
  constructor(
    private readonly account: CustomerAccountService,
    private readonly orders: OrderAccessService,
  ) {}

  @Patch()
  async updateProfile(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() input: UpdateCustomerProfileDto,
  ): Promise<CustomerProfileResponse> {
    return this.account.updateProfile(customer.id, input);
  }

  @Post('onboarding')
  @AllowDuringOnboarding()
  @HttpCode(HttpStatus.OK)
  async completeOnboarding(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() input: OnboardingDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<CustomerProfileResponse> {
    return this.account.completeOnboarding(customer.id, input, meta);
  }

  @Delete()
  @AllowDuringOnboarding()
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteAccount(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() input: DeleteAccountDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<void> {
    await this.account.deleteAccount(customer, input.password, meta);
  }

  @Get('addresses')
  async listAddresses(@CurrentCustomer() customer: AuthenticatedCustomer): Promise<AccountAddressResponse[]> {
    return this.account.listAddresses(customer.id);
  }

  @Post('addresses')
  async addAddress(@CurrentCustomer() customer: AuthenticatedCustomer, @Body() input: AccountAddressDto): Promise<AccountAddressResponse> {
    return this.account.addAddress(customer.id, input);
  }

  @Patch('addresses/:id')
  async updateAddress(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) addressId: string,
    @Body() input: UpdateAccountAddressDto,
  ): Promise<AccountAddressResponse> {
    return this.account.updateAddress(customer.id, addressId, input);
  }

  @Delete('addresses/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteAddress(@CurrentCustomer() customer: AuthenticatedCustomer, @Param('id', ParseUUIDPipe) addressId: string): Promise<void> {
    await this.account.deleteAddress(customer.id, addressId);
  }

  @Put('consents/marketing-email')
  @HttpCode(HttpStatus.NO_CONTENT)
  async setMarketingConsent(@CurrentCustomer() customer: AuthenticatedCustomer, @Body() input: MarketingConsentDto): Promise<void> {
    await this.account.setMarketingConsent(customer.id, input.granted, 'account');
  }

  @Get('orders')
  async listOrders(@CurrentCustomer() customer: AuthenticatedCustomer, @Query() query: OrdersPageQuery): Promise<CustomerOrdersPage> {
    return this.account.listOrders(customer.id, query.page ?? 1);
  }

  /** One of this account's orders (404 for any other order, as for an unknown one). */
  @Get('orders/:orderNumber')
  async order(@CurrentCustomer() customer: AuthenticatedCustomer, @Param('orderNumber', OrderNumberPipe) orderNumber: string): Promise<OrderPublicView> {
    return this.orders.view(orderNumber, { type: 'account', customerAccountId: customer.id });
  }

  @Post('orders/:orderNumber/cancel')
  @HttpCode(HttpStatus.OK)
  async cancelOrder(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('orderNumber', OrderNumberPipe) orderNumber: string,
    @Body() input: CancelOrderDto,
  ): Promise<OrderPublicView> {
    return this.orders.cancel(orderNumber, { type: 'account', customerAccountId: customer.id }, input.reason);
  }
}
