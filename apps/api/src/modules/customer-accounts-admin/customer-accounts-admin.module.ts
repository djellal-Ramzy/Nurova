import { Module } from '@nestjs/common';
import { CustomerAuthModule } from '../customer-auth/customer-auth.module.js';
import { CustomerAccountsAdminController } from './customer-accounts-admin.controller.js';
import { CustomerAccountsAdminService } from './customer-accounts-admin.service.js';

/** Staff support of storefront customer accounts (customers.read / customers.write). */
@Module({
  imports: [CustomerAuthModule],
  controllers: [CustomerAccountsAdminController],
  providers: [CustomerAccountsAdminService],
})
export class CustomerAccountsAdminModule {}
