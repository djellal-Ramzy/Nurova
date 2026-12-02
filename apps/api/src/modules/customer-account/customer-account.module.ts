import { Module } from '@nestjs/common';
import { CustomerAuthModule } from '../customer-auth/customer-auth.module.js';
import { EmailModule } from '../email/email.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { CustomerAccountController } from './customer-account.controller.js';
import { CustomerAccountService } from './customer-account.service.js';
import { UnsubscribeController } from './unsubscribe.controller.js';
import { UnsubscribeTokensService } from './unsubscribe-tokens.service.js';

/** The signed-in customer's own account: profile, addresses, consent, orders, deletion. */
@Module({
  imports: [CustomerAuthModule, EmailModule, OrdersModule],
  controllers: [CustomerAccountController, UnsubscribeController],
  providers: [CustomerAccountService, UnsubscribeTokensService],
  exports: [UnsubscribeTokensService],
})
export class CustomerAccountModule {}
