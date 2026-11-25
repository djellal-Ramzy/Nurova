import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { CustomerProfileResponse } from '@nuvora/contracts';
import type { AuthenticatedCustomer } from '../../common/auth/authenticated-customer.js';
import { CurrentCustomer, CustomerAuthenticated } from '../../common/auth/decorators.js';
import { PrismaService } from '../../database/prisma.service.js';
import { CUSTOMER_PROFILE_SELECT, toCustomerProfile } from './customer-profile.js';

@ApiTags('customer')
@Controller('customer/me')
@CustomerAuthenticated()
export class CustomerMeController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async me(@CurrentCustomer() customer: AuthenticatedCustomer): Promise<CustomerProfileResponse> {
    const row = await this.prisma.customerAccount.findUniqueOrThrow({
      where: { id: customer.id },
      select: CUSTOMER_PROFILE_SELECT,
    });
    return toCustomerProfile(row);
  }
}
