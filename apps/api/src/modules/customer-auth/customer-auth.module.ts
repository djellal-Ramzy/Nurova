import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { AccountTokensModule } from '../account-tokens/account-tokens.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { CustomerAuthService } from './customer-auth.service.js';
import { CustomerCredentialsService } from './customer-credentials.service.js';
import { CustomerCsrfGuard } from './guards/customer-csrf.guard.js';
import { EmailModule } from '../email/email.module.js';
import { CustomerIdentityService } from './customer-identity.service.js';
import { CustomerAccessTokenService } from './customer-access-token.service.js';
import { CustomerAuthController } from './customer-auth.controller.js';
import { CustomerGrantsService } from './customer-grants.service.js';
import { CustomerRegistrationService } from './customer-registration.service.js';
import { CustomerAuthCookies } from './customer-auth-cookies.js';
import { CustomerMeController } from './customer-me.controller.js';
import { CustomerSessionsService } from './customer-sessions.service.js';
import { CustomerAccessTokenGuard } from './guards/customer-access-token.guard.js';

/**
 * Storefront customer authentication: a separate audience with its own
 * tokens, sessions and cookies. Its global guard only acts on
 * @CustomerAuthenticated() routes (registered after AuthModule, so the rate
 * limiter still runs first).
 */
@Module({
  imports: [JwtModule.register({}), AuthModule, EmailModule, AccountTokensModule],
  controllers: [CustomerAuthController, CustomerMeController],
  providers: [
    CustomerIdentityService,
    CustomerAccessTokenService,
    CustomerSessionsService,
    CustomerAuthCookies,
    CustomerGrantsService,
    CustomerRegistrationService,
    CustomerAuthService,
    CustomerCredentialsService,
    CustomerCsrfGuard,
    { provide: APP_GUARD, useClass: CustomerAccessTokenGuard },
  ],
  exports: [
    CustomerIdentityService,
    CustomerAccessTokenService,
    CustomerSessionsService,
    CustomerAuthCookies,
    CustomerGrantsService,
    CustomerRegistrationService,
  ],
})
export class CustomerAuthModule {}
