import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { CustomerAccountDetail, CustomerAccountsPage } from '@nuvora/contracts';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { CurrentUser, RequestMeta, RequirePermissions, type RequestMetadata } from '../../common/auth/decorators.js';
import { CustomerAccountsAdminService } from './customer-accounts-admin.service.js';
import { CustomerAccountsQuery, CustomerAccountStatusDto } from './dto/customer-accounts-admin.dto.js';

@ApiTags('customer accounts (back office)')
@ApiBearerAuth()
@Controller('customer-accounts')
export class CustomerAccountsAdminController {
  constructor(private readonly accounts: CustomerAccountsAdminService) {}

  @Get()
  @RequirePermissions('customers.read')
  async list(@Query() query: CustomerAccountsQuery): Promise<CustomerAccountsPage> {
    return this.accounts.list(query.q, query.page ?? 1);
  }

  @Get(':id')
  @RequirePermissions('customers.read')
  async get(@Param('id', ParseUUIDPipe) id: string): Promise<CustomerAccountDetail> {
    return this.accounts.get(id);
  }

  @Patch(':id/status')
  @RequirePermissions('customers.write')
  async setStatus(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: CustomerAccountStatusDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<CustomerAccountDetail> {
    return this.accounts.setStatus(actor, id, input.isActive, meta);
  }

  @Post(':id/revoke-sessions')
  @RequirePermissions('customers.write')
  @HttpCode(HttpStatus.NO_CONTENT)
  async revokeSessions(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<void> {
    await this.accounts.revokeSessions(actor, id, meta);
  }

  @Post(':id/resend-verification')
  @RequirePermissions('customers.write')
  @HttpCode(HttpStatus.NO_CONTENT)
  async resendVerification(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<void> {
    await this.accounts.resendVerification(actor, id, meta);
  }
}
