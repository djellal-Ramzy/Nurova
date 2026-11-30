import { Module, type ExecutionContext } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule, type ThrottlerStorage } from '@nestjs/throttler';
import { AUTH_RATE_LIMITED_KEY } from '../../common/auth/decorators.js';
import {
  AuthSettings,
  MS_PER_MINUTE,
} from '../../common/security/auth-settings.js';
import { RATE_LIMIT_STORAGE, RateLimitStorageModule } from '../../common/security/rate-limit-storage.module.js';
import { AccountTokensModule } from '../account-tokens/account-tokens.module.js';
import { EmailModule } from '../email/email.module.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { OwnerRecoveryService } from './owner-recovery.service.js';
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
    // Per client IP (Express "trust proxy" decides what the IP; IPv6 grouped by /64).
    // - "api": ONE budget per client across all routes. The library's default
    //   key includes the route, which would make it a per-route limit.
    // - "auth": only on @AuthRateLimited() routes, counted per route.
    // Counters live in memory (per instance) unless RATE_LIMIT_STORE=redis shares them.
    ThrottlerModule.forRootAsync({
      imports: [RateLimitStorageModule],
      inject: [AuthSettings, RATE_LIMIT_STORAGE],
      useFactory: (settings: AuthSettings, storage: ThrottlerStorage | null) => ({
        ...(storage ? { storage } : {}),
        throttlers: [
          {
            name: 'api',
            ttl: MS_PER_MINUTE,
            limit: settings.apiRateLimitPerMinute,
            generateKey: (_context: ExecutionContext, tracker: string, name: string) =>
              `${name}:${tracker}`,
          },
          {
            name: 'auth',
            ttl: MS_PER_MINUTE,
            limit: settings.authRateLimitPerMinute,
            skipIf: (context: ExecutionContext) =>
              ![context.getHandler(), context.getClass()].some((target) =>
                Reflect.getMetadata(AUTH_RATE_LIMITED_KEY, target),
              ),
          },
        ],
      }),
    }),
    SessionsModule,
    EmailModule,
    AccountTokensModule,
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    AccessTokenService,
    AuthenticatedUserLoader,
    AuthCookies,
    CsrfGuard,
    LoginAttemptsService,
    OwnerRecoveryService,
    // Order matters: rate limiting first (cheap, stops floods before any
    // database work), then authentication, then authorization.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AccessTokenGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
  // Customer sign-in reuses the lockout (with its own identity keys).
  exports: [LoginAttemptsService],
})
export class AuthModule {}
