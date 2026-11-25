import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { CustomerAccessTokenService } from './customer-access-token.service.js';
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
  imports: [JwtModule.register({})],
  controllers: [CustomerMeController],
  providers: [
    CustomerAccessTokenService,
    CustomerSessionsService,
    CustomerAuthCookies,
    { provide: APP_GUARD, useClass: CustomerAccessTokenGuard },
  ],
  exports: [CustomerAccessTokenService, CustomerSessionsService, CustomerAuthCookies],
})
export class CustomerAuthModule {}
