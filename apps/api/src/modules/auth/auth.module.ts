import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import {
  AuthSettings,
  MS_PER_MINUTE,
} from '../../common/security/auth-settings.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { AccessTokenService } from './access-token.service.js';
import { AuthCookies } from './auth-cookies.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { AuthenticatedUserLoader } from './authenticated-user.loader.js';
import { AccessTokenGuard } from './guards/access-token.guard.js';
import { CsrfGuard } from './guards/csrf.guard.js';
import { PermissionsGuard } from './guards/permissions.guard.js';
import { LoginAttemptsService } from './login-attempts.service.js';

@Module({
  imports: [
    // Secrets and lifetimes are passed per call by AccessTokenService.
    JwtModule.register({}),
    // Only applied where @UseGuards(ThrottlerGuard) is declared (auth endpoints).
    ThrottlerModule.forRootAsync({
      inject: [AuthSettings],
      useFactory: (settings: AuthSettings) => ({
        throttlers: [
          {
            name: 'auth',
            ttl: MS_PER_MINUTE,
            limit: settings.authRateLimitPerMinute,
          },
        ],
      }),
    }),
    SessionsModule,
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    AccessTokenService,
    AuthenticatedUserLoader,
    AuthCookies,
    CsrfGuard,
    LoginAttemptsService,
    // Order matters: authentication first, then authorization.
    { provide: APP_GUARD, useClass: AccessTokenGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AuthModule {}
