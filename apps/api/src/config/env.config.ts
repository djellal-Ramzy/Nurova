import { plainToInstance, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  MinLength,
  ValidateIf,
  validateSync,
} from 'class-validator';
import { DEFAULT_PASSWORD_POLICY } from '@nuvora/validation';
import { parseKeyring } from '../modules/integrations/secret-box.js';

/** How e-mail leaves the API: "log" (development, nothing sent) or Brevo. */
/** Where rate-limit counters live: per instance, or shared through Redis. */
export enum RateLimitStore {
  Memory = 'memory',
  Redis = 'redis',
}

export enum EmailTransportKind {
  Log = 'log',
  Brevo = 'brevo',
}

export enum NodeEnv {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

/** HS256 keys shorter than the hash output weaken the MAC. */
const MIN_SECRET_LENGTH = 32;
const MAX_CHARACTER_CLASSES = 4;

const DEFAULT_API_PORT = 3001;
const SECONDS_PER_MINUTE = 60;
const DEFAULT_ACCESS_TOKEN_TTL_MINUTES = 15;
const DEFAULT_REFRESH_IDLE_TTL_DAYS = 7;
const DEFAULT_REFRESH_ABSOLUTE_TTL_DAYS = 30;
const DEFAULT_LOGIN_MAX_FAILURES = 10;
const DEFAULT_LOGIN_FAILURE_WINDOW_MINUTES = 15;
const DEFAULT_AUTH_RATE_LIMIT_PER_MINUTE = 10;
/** Backstop across all addresses; far above what a person mistyping a password reaches. */
const DEFAULT_LOGIN_MAX_FAILURES_PER_IDENTITY = 100;
const DEFAULT_API_RATE_LIMIT_PER_MINUTE = 300;
const DEFAULT_SESSION_RETENTION_DAYS = 30;
/** Must cover the 90-day "known client" window of the sign-in lockout. */
const MIN_AUTH_ATTEMPT_RETENTION_DAYS = 90;
const DEFAULT_MAINTENANCE_INTERVAL_MINUTES = 60;
const DEFAULT_EMAIL_DISPATCH_INTERVAL_SECONDS = 10;
const DEFAULT_OUTBOX_INTERVAL_SECONDS = 5;
const DEFAULT_SHIPMENT_TRACKING_INTERVAL_SECONDS = 60;
const DEFAULT_SHIPPING_SYNC_INTERVAL_MINUTES = 60;
const DEFAULT_CUSTOMER_REFRESH_TTL_DAYS = 30;

class EnvironmentVariables {
  @IsEnum(NodeEnv)
  NODE_ENV: NodeEnv = NodeEnv.Development;

  @IsNumber()
  @Type(() => Number)
  API_PORT: number = DEFAULT_API_PORT;

  @IsString()
  DATABASE_URL!: string;

  @IsString()
  NEXT_PUBLIC_API_URL = 'http://localhost:3001';

  /** Public address of this API (no trailing slash): OAuth redirect URIs are built from it. */
  @IsString()
  PUBLIC_API_URL = 'http://localhost:3001';

  /** Google OAuth client (Google Cloud Console). Unset: Google sign-in is off (404). */
  @IsOptional()
  @IsString()
  GOOGLE_CLIENT_ID?: string;

  @IsOptional()
  @IsString()
  GOOGLE_CLIENT_SECRET?: string;

  /** Public address of the web app; links in e-mails point here (no trailing slash). */
  @IsString()
  PUBLIC_WEB_URL = 'http://localhost:3000';

  /** Browser origin(s) of the back-office, comma-separated. Used for CORS. */
  @IsString()
  WEB_ORIGIN = 'http://localhost:3000';

  @IsString()
  @MinLength(MIN_SECRET_LENGTH)
  JWT_ACCESS_SECRET!: string;

  /** Pepper for refresh-token hashes (HMAC-SHA256). */
  @IsString()
  @MinLength(MIN_SECRET_LENGTH)
  JWT_REFRESH_SECRET!: string;

  @IsString()
  REDIS_URL = 'redis://localhost:6379';

  /** "redis" shares rate-limit counters between API instances (REDIS_URL); "memory" keeps them per instance. */
  @IsEnum(RateLimitStore, { message: 'RATE_LIMIT_STORE must be one of: memory, redis' })
  RATE_LIMIT_STORE: RateLimitStore = RateLimitStore.Memory;

  @IsInt()
  @Min(1)
  @Type(() => Number)
  ACCESS_TOKEN_TTL_SECONDS: number =
    DEFAULT_ACCESS_TOKEN_TTL_MINUTES * SECONDS_PER_MINUTE;

  @IsInt()
  @Min(1)
  @Type(() => Number)
  REFRESH_TOKEN_IDLE_TTL_DAYS: number = DEFAULT_REFRESH_IDLE_TTL_DAYS;

  @IsInt()
  @Min(1)
  @Type(() => Number)
  REFRESH_TOKEN_ABSOLUTE_TTL_DAYS: number = DEFAULT_REFRESH_ABSOLUTE_TTL_DAYS;

  @IsString()
  JWT_ISSUER = 'nuvora-api';

  @IsString()
  JWT_AUDIENCE = 'nuvora-backoffice';

  /** Audience of customer access tokens; must differ from JWT_AUDIENCE. */
  @IsString()
  CUSTOMER_JWT_AUDIENCE = 'nuvora-customer';

  /** Days a customer stays signed in without using the store (rolling). */
  @IsInt()
  @Min(1)
  @Type(() => Number)
  CUSTOMER_REFRESH_TTL_DAYS: number = DEFAULT_CUSTOMER_REFRESH_TTL_DAYS;

  /** Defaults to true in production, false elsewhere (plain-HTTP localhost). */
  @IsOptional()
  @IsBoolean()
  AUTH_COOKIE_SECURE?: boolean;

  @IsOptional()
  @IsString()
  AUTH_COOKIE_DOMAIN?: string;

  @IsInt()
  @Min(1)
  @Type(() => Number)
  PASSWORD_MIN_LENGTH: number = DEFAULT_PASSWORD_POLICY.minLength;

  @IsInt()
  @Min(0)
  @Max(MAX_CHARACTER_CLASSES)
  @Type(() => Number)
  PASSWORD_MIN_CHAR_CLASSES: number =
    DEFAULT_PASSWORD_POLICY.minCharacterClasses;

  /** Failed logins tolerated per e-mail *and client address* within the window before refusing. */
  @IsInt()
  @Min(1)
  @Type(() => Number)
  LOGIN_MAX_FAILURES: number = DEFAULT_LOGIN_MAX_FAILURES;

  /** Failed logins tolerated per e-mail from all addresses together (distributed attacks). */
  @IsInt()
  @Min(1)
  @Type(() => Number)
  LOGIN_MAX_FAILURES_PER_IDENTITY: number = DEFAULT_LOGIN_MAX_FAILURES_PER_IDENTITY;

  /** Requests per minute per client IP on every route. */
  @IsInt()
  @Min(1)
  @Type(() => Number)
  API_RATE_LIMIT_PER_MINUTE: number = DEFAULT_API_RATE_LIMIT_PER_MINUTE;

  /** Days a revoked or expired session is kept before the purge deletes it. */
  @IsInt()
  @Min(1)
  @Type(() => Number)
  SESSION_RETENTION_DAYS: number = DEFAULT_SESSION_RETENTION_DAYS;

  /** Days sign-in attempts are kept. */
  @IsInt()
  @Min(MIN_AUTH_ATTEMPT_RETENTION_DAYS)
  @Type(() => Number)
  AUTH_ATTEMPT_RETENTION_DAYS: number = MIN_AUTH_ATTEMPT_RETENTION_DAYS;

  /** Minutes between maintenance purges; 0 disables the schedule. */
  @IsInt()
  @Min(0)
  @Type(() => Number)
  MAINTENANCE_INTERVAL_MINUTES: number = DEFAULT_MAINTENANCE_INTERVAL_MINUTES;

  /** Serve Swagger UI at /docs. Defaults to off in production, on elsewhere. */
  @IsOptional()
  @IsBoolean()
  API_DOCS_ENABLED?: boolean;

  @IsInt()
  @Min(1)
  @Type(() => Number)
  LOGIN_FAILURE_WINDOW_MINUTES: number = DEFAULT_LOGIN_FAILURE_WINDOW_MINUTES;

  /** Requests per minute per IP on /auth/login, /auth/refresh, /auth/logout. */
  @IsInt()
  @Min(1)
  @Type(() => Number)
  AUTH_RATE_LIMIT_PER_MINUTE: number = DEFAULT_AUTH_RATE_LIMIT_PER_MINUTE;

  @IsEnum(EmailTransportKind, { message: 'EMAIL_TRANSPORT must be one of: log, brevo' })
  EMAIL_TRANSPORT: EmailTransportKind = EmailTransportKind.Log;

  /** Sender of every e-mail, "Name <address>". The domain must be verified with the provider. */
  @IsString()
  EMAIL_FROM = 'NUVORA <no-reply@localhost>';

  /** Seconds between e-mail outbox rounds; 0 disables the schedule (tests dispatch directly). */
  @IsInt()
  @Min(0)
  @Type(() => Number)
  EMAIL_DISPATCH_INTERVAL_SECONDS: number = DEFAULT_EMAIL_DISPATCH_INTERVAL_SECONDS;

  /** Seconds between outbox rounds (carrier calls, notifications…); 0 disables the schedule (tests run it directly). */
  @IsInt()
  @Min(0)
  @Type(() => Number)
  OUTBOX_INTERVAL_SECONDS: number = DEFAULT_OUTBOX_INTERVAL_SECONDS;

  /** Seconds between rounds of carrier tracking polls (each shipment waits its provider's interval); 0 disables. */
  @IsInt()
  @Min(0)
  @Type(() => Number)
  SHIPMENT_TRACKING_INTERVAL_SECONDS: number = DEFAULT_SHIPMENT_TRACKING_INTERVAL_SECONDS;

  /** Minutes between checks for connections whose provider locations are due for their daily sync; 0 disables. */
  @IsInt()
  @Min(0)
  @Type(() => Number)
  SHIPPING_SYNC_INTERVAL_MINUTES: number = DEFAULT_SHIPPING_SYNC_INTERVAL_MINUTES;

  @ValidateIf((env: EnvironmentVariables) => env.EMAIL_TRANSPORT === EmailTransportKind.Brevo)
  @IsString({ message: 'BREVO_API_KEY is required when EMAIL_TRANSPORT=brevo' })
  @MinLength(1, { message: 'BREVO_API_KEY is required when EMAIL_TRANSPORT=brevo' })
  BREVO_API_KEY?: string;

  /** Cloudinary account for product media. Without all three, media endpoints answer 503. */
  @IsOptional()
  @IsString()
  CLOUDINARY_CLOUD_NAME?: string;

  @IsOptional()
  @IsString()
  CLOUDINARY_API_KEY?: string;

  /** Server only: never sent to the browser. */
  @IsOptional()
  @IsString()
  CLOUDINARY_API_SECRET?: string;

  // Folder of every upload: letters, digits, "_" and "-", optionally nested with "/". Matches "nuvora", "nuvora/prod"; rejects "/nuvora", "nuvora/", "a b".
  // https://regex101.com/?flavor=javascript&regex=%5E%5BA-Za-z0-9_-%5D%2B%28%2F%5BA-Za-z0-9_-%5D%2B%29*%24&flags=gm&testString=nuvora%0Anuvora%2Fprod%0A%2Fnuvora%0Anuvora%2F%0Aa%20b
  @Matches(/^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/, { message: 'CLOUDINARY_FOLDER must be a folder path like "nuvora" or "nuvora/prod"' })
  CLOUDINARY_FOLDER = 'nuvora';

  /**
   * Keys that encrypt integration credentials at rest (carriers, later SMS):
   * JSON {"<version>": "<base64 of 32 random bytes>"}. Required in
   * production. Keep old versions after a rotation until every credential
   * is re-encrypted (`pnpm --filter @nuvora/api credentials:reencrypt`).
   */
  @IsOptional()
  @IsString()
  INTEGRATIONS_ENCRYPTION_KEYS?: string;

  /**
   * Key of the one-way hashes kept for fraud checks (customer IP on orders).
   * Unset: no IP-derived value is stored at all. Changing it makes old and
   * new hashes incomparable (they expire after privacy.ipHashRetentionDays).
   */
  @IsOptional()
  @IsString()
  @MinLength(MIN_SECRET_LENGTH)
  PRIVACY_HASH_KEY?: string;

  /** Version in INTEGRATIONS_ENCRYPTION_KEYS used for new encryptions. */
  @IsOptional()
  @IsString()
  INTEGRATIONS_ENCRYPTION_ACTIVE_KEY?: string;

  /** Express "trust proxy" value (e.g. "loopback", "1", "10.0.0.0/8"). Unset = no proxy trusted. */
  @IsOptional()
  @IsString()
  TRUST_PROXY?: string;
}

export type ValidatedEnvironment = EnvironmentVariables;

const parseBoolean = (value: unknown): unknown =>
  typeof value === 'string'
    ? ['true', '1', 'yes'].includes(value.toLowerCase())
    : value;

/**
 * Optional boolean flags. Parsed explicitly: implicit conversion would turn
 * the string "false" into true (any non-empty string is truthy).
 */
const BOOLEAN_FLAGS = ['AUTH_COOKIE_SECURE', 'API_DOCS_ENABLED'] as const;

const parseBooleanFlags = (
  config: Record<string, unknown>,
): Record<string, unknown> =>
  Object.fromEntries(
    BOOLEAN_FLAGS.filter((key) => config[key] !== undefined).map((key) => [
      key,
      parseBoolean(config[key]),
    ]),
  );

// A local or unencrypted address. Matches "http://localhost:3000", "https://127.0.0.1" and "http://shop.dz"; rejects "https://shop.example.dz".
// https://regex101.com/?flavor=javascript&flags=i&regex=%5Ehttp%3A%7C%5E%5Ba-z%5D%2B%3A%5C%2F%5C%2F(localhost%7C127%5C.%7C%5C%5B%3F%3A%3A1)&testString=http%3A%2F%2Flocalhost%3A3000%0Ahttps%3A%2F%2F127.0.0.1%0Ahttp%3A%2F%2Fshop.dz%0Ahttps%3A%2F%2Fshop.example.dz
const LOCAL_OR_PLAIN_URL = /^http:|^[a-z]+:\/\/(localhost|127\.|\[?::1)/i;

/**
 * Production must point e-mail links and OAuth redirects at the real, HTTPS
 * site, and send from a real domain: the defaults are for development only.
 */
const assertPublicAddresses = (config: EnvironmentVariables): void => {
  const local: string[] = (['PUBLIC_WEB_URL', 'PUBLIC_API_URL'] as const).filter((key) => LOCAL_OR_PLAIN_URL.test(config[key]));
  if (config.EMAIL_FROM.includes('@localhost')) local.push('EMAIL_FROM');
  if (local.length) {
    throw new Error(`Invalid environment configuration: set real HTTPS addresses in production for ${local.join(', ')}`);
  }
};

/**
 * A malformed keyring fails at boot in every environment; production also
 * refuses to start without one (credentials could not be stored).
 */
const assertIntegrationKeys = (config: EnvironmentVariables): void => {
  const keyring = parseKeyring(config.INTEGRATIONS_ENCRYPTION_KEYS, config.INTEGRATIONS_ENCRYPTION_ACTIVE_KEY);
  if (!keyring && config.NODE_ENV === NodeEnv.Production) {
    throw new Error('Invalid environment configuration: INTEGRATIONS_ENCRYPTION_KEYS and INTEGRATIONS_ENCRYPTION_ACTIVE_KEY are required in production');
  }
};

export const validateEnvironment = (
  config: Record<string, unknown>,
): ValidatedEnvironment => {
  const validatedConfig = plainToInstance(
    EnvironmentVariables,
    { ...config, ...parseBooleanFlags(config) },
    { enableImplicitConversion: true },
  );

  const errors = validateSync(validatedConfig, {
    skipMissingProperties: false,
  });

  if (errors.length) {
    throw new Error(
      `Invalid environment configuration: ${errors.map((error) => error.toString()).join(', ')}`,
    );
  }
  if (validatedConfig.CUSTOMER_JWT_AUDIENCE === validatedConfig.JWT_AUDIENCE) {
    throw new Error('Invalid environment configuration: CUSTOMER_JWT_AUDIENCE must differ from JWT_AUDIENCE');
  }
  // Production must really send: the log transport would silently drop every
  // verification and reset e-mail.
  if (
    validatedConfig.NODE_ENV === NodeEnv.Production &&
    validatedConfig.EMAIL_TRANSPORT === EmailTransportKind.Log
  ) {
    throw new Error('Invalid environment configuration: EMAIL_TRANSPORT=log is not allowed in production');
  }
  if (validatedConfig.NODE_ENV === NodeEnv.Production) assertPublicAddresses(validatedConfig);
  assertIntegrationKeys(validatedConfig);

  return validatedConfig;
};

export const appConfiguration = () => ({
  nodeEnv: process.env.NODE_ENV ?? NodeEnv.Development,
  port: Number(process.env.API_PORT ?? DEFAULT_API_PORT),
  databaseUrl: process.env.DATABASE_URL,
  frontendUrl: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
});
