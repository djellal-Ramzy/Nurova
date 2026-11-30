import { Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import { NodeEnv, RateLimitStore, type ValidatedEnvironment } from '../../config/env.config.js';
import { RedisThrottlerStorage } from './redis-throttler-storage.js';

/** The shared rate-limit store, or null for the library's in-memory one. */
export const RATE_LIMIT_STORAGE = Symbol('RATE_LIMIT_STORAGE');
const RATE_LIMIT_REDIS = Symbol('RATE_LIMIT_REDIS');

/**
 * Where rate-limit counters live (task G2). RATE_LIMIT_STORE=redis shares
 * them between API instances through REDIS_URL; "memory" (the default)
 * keeps them per instance, which is fine for a single instance and the
 * tests. Commands fail fast when Redis is down (no offline queue), and the
 * store then lets requests through rather than blocking the shop.
 */
@Module({
  providers: [
    {
      provide: RATE_LIMIT_REDIS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<ValidatedEnvironment, true>): Redis | null => {
        const store = config.get('RATE_LIMIT_STORE', { infer: true });
        if (store !== RateLimitStore.Redis) {
          if (config.get('NODE_ENV', { infer: true }) === NodeEnv.Production) {
            new Logger('RateLimit').warn('RATE_LIMIT_STORE=memory: each API instance counts on its own. Use redis when running more than one instance.');
          }
          return null;
        }
        return new Redis(config.get('REDIS_URL', { infer: true }), { maxRetriesPerRequest: 1, enableOfflineQueue: false });
      },
    },
    {
      provide: RATE_LIMIT_STORAGE,
      inject: [RATE_LIMIT_REDIS],
      useFactory: (redis: Redis | null): RedisThrottlerStorage | null => (redis ? new RedisThrottlerStorage(redis) : null),
    },
  ],
  exports: [RATE_LIMIT_STORAGE],
})
export class RateLimitStorageModule implements OnApplicationShutdown {
  constructor(@Inject(RATE_LIMIT_REDIS) private readonly redis: Redis | null) {}

  async onApplicationShutdown(): Promise<void> {
    await this.redis?.quit().catch(() => undefined);
  }
}
