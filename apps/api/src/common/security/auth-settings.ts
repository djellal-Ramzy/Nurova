import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { PasswordPolicy } from '@nuvora/validation';
import { DEFAULT_PASSWORD_POLICY } from '@nuvora/validation';
import { NodeEnv, type ValidatedEnvironment } from '../../config/env.config.js';

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_DAY = 1440;
const MS_PER_MINUTE = SECONDS_PER_MINUTE * MS_PER_SECOND;
const MS_PER_DAY = MINUTES_PER_DAY * MS_PER_MINUTE;
/** A customer session ends after this long even if used every day. */
const CUSTOMER_SESSION_ABSOLUTE_DAYS = 180;

/** Typed, validated view of every auth-related environment variable. */
@Injectable()
export class AuthSettings {
  readonly accessTokenSecret: string;
  readonly refreshTokenPepper: string;
  readonly accessTokenTtlSeconds: number;
  readonly refreshIdleTtlMs: number;
  readonly refreshAbsoluteTtlMs: number;
  readonly issuer: string;
  readonly audience: string;
  readonly cookieSecure: boolean;
  readonly cookieDomain: string | undefined;
  readonly passwordPolicy: PasswordPolicy;
  readonly loginMaxFailures: number;
  readonly loginMaxFailuresPerIdentity: number;
  readonly loginFailureWindowMs: number;
  readonly authRateLimitPerMinute: number;
  readonly apiRateLimitPerMinute: number;
  readonly customerAudience: string;
  readonly customerRefreshIdleTtlMs: number;
  readonly customerRefreshAbsoluteTtlMs: number;

  constructor(config: ConfigService<ValidatedEnvironment, true>) {
    const isProduction =
      config.get('NODE_ENV', { infer: true }) === NodeEnv.Production;
    this.accessTokenSecret = config.get('JWT_ACCESS_SECRET', { infer: true });
    this.refreshTokenPepper = config.get('JWT_REFRESH_SECRET', { infer: true });
    this.accessTokenTtlSeconds = config.get('ACCESS_TOKEN_TTL_SECONDS', {
      infer: true,
    });
    this.refreshIdleTtlMs =
      config.get('REFRESH_TOKEN_IDLE_TTL_DAYS', { infer: true }) * MS_PER_DAY;
    this.refreshAbsoluteTtlMs =
      config.get('REFRESH_TOKEN_ABSOLUTE_TTL_DAYS', { infer: true }) *
      MS_PER_DAY;
    this.issuer = config.get('JWT_ISSUER', { infer: true });
    this.audience = config.get('JWT_AUDIENCE', { infer: true });
    this.cookieSecure =
      config.get('AUTH_COOKIE_SECURE', { infer: true }) ?? isProduction;
    this.cookieDomain = config.get('AUTH_COOKIE_DOMAIN', { infer: true });
    this.passwordPolicy = {
      minLength: config.get('PASSWORD_MIN_LENGTH', { infer: true }),
      maxLength: DEFAULT_PASSWORD_POLICY.maxLength,
      minCharacterClasses: config.get('PASSWORD_MIN_CHAR_CLASSES', {
        infer: true,
      }),
    };
    this.loginMaxFailures = config.get('LOGIN_MAX_FAILURES', { infer: true });
    this.loginMaxFailuresPerIdentity = config.get(
      'LOGIN_MAX_FAILURES_PER_IDENTITY',
      { infer: true },
    );
    this.apiRateLimitPerMinute = config.get('API_RATE_LIMIT_PER_MINUTE', {
      infer: true,
    });
    this.loginFailureWindowMs =
      config.get('LOGIN_FAILURE_WINDOW_MINUTES', { infer: true }) *
      MS_PER_MINUTE;
    this.authRateLimitPerMinute = config.get('AUTH_RATE_LIMIT_PER_MINUTE', {
      infer: true,
    });
    this.customerAudience = config.get('CUSTOMER_JWT_AUDIENCE', { infer: true });
    this.customerRefreshIdleTtlMs = config.get('CUSTOMER_REFRESH_TTL_DAYS', { infer: true }) * MS_PER_DAY;
    this.customerRefreshAbsoluteTtlMs = CUSTOMER_SESSION_ABSOLUTE_DAYS * MS_PER_DAY;
  }
}

export { MS_PER_DAY, MS_PER_MINUTE, MS_PER_SECOND };
