import { hkdfSync } from 'node:crypto';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IdempotencyModule } from '@nestjs/idempotency';
import type { ValidatedEnvironment } from '../../config/env.config.js';
import { PrismaIdempotencyStore } from './prisma-idempotency.store.js';

const KEY_BYTES = 32;
const ENCRYPTION_INFO = 'nuvora:idempotency:v1';

/**
 * The encryption key of stored responses (a placed order's response carries
 * its access token). Derived from the access-token secret, so no new secret
 * is needed; rotating that secret only makes the last 24 h of stored
 * responses unreadable, and those retries run again (the order-creation
 * duplicate guard still returns the first order).
 */
const encryptionKeyFrom = (secret: string): Buffer => Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(0), ENCRYPTION_INFO, KEY_BYTES));

/**
 * `Idempotency-Key` support (`@nestjs/idempotency`) on routes marked
 * `@Idempotent()`, stored in `idempotency_keys`. Replays last 24 h; scope and
 * `required` are set per route.
 */
@Module({
  imports: [
    IdempotencyModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<ValidatedEnvironment, true>) => ({
        ttl: '24h',
        encryption: { keys: [encryptionKeyFrom(config.get('JWT_ACCESS_SECRET', { infer: true }))] },
      }),
    }),
  ],
  providers: [PrismaIdempotencyStore],
})
export class RequestIdempotencyModule {}
