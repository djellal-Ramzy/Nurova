import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { CheckYourEmailResponse, CustomerProfileResponse, SessionResponse } from '@nuvora/contracts';
import type { AuthenticatedCustomer } from '../../common/auth/authenticated-customer.js';
import {
  AllowDuringOnboarding,
  CurrentCustomer,
  CustomerAuthenticated,
  RequestMeta,
  type RequestMetadata,
} from '../../common/auth/decorators.js';
import { PrismaService } from '../../database/prisma.service.js';
import { ChangePasswordDto } from '../auth/dto/auth.dto.js';
import { CustomerCredentialsService } from './customer-credentials.service.js';
import { CUSTOMER_PROFILE_SELECT, toCustomerProfile } from './customer-profile.js';
import { CustomerSessionsService } from './customer-sessions.service.js';
import { ChangeEmailDto } from './dto/registration.dto.js';

@ApiTags('customer')
@Controller('customer/me')
@CustomerAuthenticated()
export class CustomerMeController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly credentials: CustomerCredentialsService,
    private readonly sessions: CustomerSessionsService,
  ) {}

  @Get()
  @AllowDuringOnboarding()
  async me(@CurrentCustomer() customer: AuthenticatedCustomer): Promise<CustomerProfileResponse> {
    const row = await this.prisma.customerAccount.findUniqueOrThrow({
      where: { id: customer.id },
      select: CUSTOMER_PROFILE_SELECT,
    });
    return toCustomerProfile(row);
  }

  @Patch('password')
  @HttpCode(HttpStatus.NO_CONTENT)
  async changePassword(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() input: ChangePasswordDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<void> {
    await this.credentials.changePassword(customer, input, meta);
  }

  @Post('email')
  @HttpCode(HttpStatus.ACCEPTED)
  async changeEmail(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() input: ChangeEmailDto,
  ): Promise<CheckYourEmailResponse> {
    await this.credentials.requestEmailChange(customer, input);
    return { status: 'check_your_email' };
  }

  @Get('sessions')
  async listSessions(@CurrentCustomer() customer: AuthenticatedCustomer): Promise<SessionResponse[]> {
    return this.sessions.listActive(customer.id, customer.sessionId);
  }

  @Delete('sessions/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async revokeSession(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) sessionId: string,
  ): Promise<void> {
    await this.sessions.revokeOwn(customer.id, sessionId);
  }
}
