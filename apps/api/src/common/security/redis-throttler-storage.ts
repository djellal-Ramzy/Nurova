import { Logger } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';

/** What a rate-limit check returns (the shape of @nestjs/throttler's storage record). */
export type ThrottlerRecord = { totalHits: number; timeToExpire: number; isBlocked: boolean; timeToBlockExpire: number };

/** A MULTI transaction: commands queue, exec runs them atomically. */
export type RateLimitTransaction = {
  incr(key: string): RateLimitTransaction;
  pexpire(key: string, milliseconds: number, mode: 'NX'): RateLimitTransaction;
  pttl(key: string): RateLimitTransaction;
  exec(): Promise<[Error | null, unknown][] | null>;
};

/** The few Redis commands the store uses (ioredis provides them; tests use a fake). */
export type RateLimitRedis = {
  pttl(key: string): Promise<number>;
  multi(): RateLimitTransaction;
  set(key: string, value: string, unit: 'PX', milliseconds: number, mode: 'NX'): Promise<unknown>;
};

const KEY_PREFIX = 'nuvora:throttle';
const MS_PER_SECOND = 1000;
/** A Redis outage is logged at most this often (every request would hit it). */
const OUTAGE_LOG_INTERVAL_MS = 60_000;

const secondsOf = (milliseconds: number): number => Math.max(0, Math.ceil(milliseconds / MS_PER_SECOND));

/**
 * Rate-limit counters shared by every API instance (task G2), so the
 * per-client budget holds behind a load balancer. Fixed window per key:
 * INCR, with the window's expiry set on the first hit only (PEXPIRE NX).
 * Over the limit, a block key holds the client out for the block duration
 * (the window when none is set). If Redis cannot be reached the request is
 * let through and the outage logged: rate limiting is a protection, not a
 * reason to take the shop down.
 */
export class RedisThrottlerStorage implements ThrottlerStorage {
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private lastOutageLog = 0;

  constructor(private readonly redis: RateLimitRedis) {}

  async increment(key: string, ttl: number, limit: number, blockDuration: number, throttlerName: string): Promise<ThrottlerRecord> {
    const hitsKey = `${KEY_PREFIX}:${throttlerName}:${key}`;
    const blockKey = `${hitsKey}:blocked`;
    try {
      const blockedFor = await this.redis.pttl(blockKey);
      if (blockedFor > 0) return { totalHits: limit + 1, timeToExpire: secondsOf(blockedFor), isBlocked: true, timeToBlockExpire: secondsOf(blockedFor) };

      const results = await this.redis.multi().incr(hitsKey).pexpire(hitsKey, ttl, 'NX').pttl(hitsKey).exec();
      const failure = results?.find(([error]) => error !== null)?.[0];
      if (!results || failure) throw failure ?? new Error('Redis transaction aborted');
      const totalHits = Number(results[0]?.[1]);
      const windowLeft = Number(results[2]?.[1]);
      const timeToExpire = secondsOf(windowLeft > 0 ? windowLeft : ttl);
      if (totalHits <= limit) return { totalHits, timeToExpire, isBlocked: false, timeToBlockExpire: 0 };

      const block = blockDuration > 0 ? blockDuration : ttl;
      await this.redis.set(blockKey, '1', 'PX', block, 'NX');
      return { totalHits, timeToExpire, isBlocked: true, timeToBlockExpire: secondsOf(block) };
    } catch (error: unknown) {
      this.logOutage(error);
      return { totalHits: 0, timeToExpire: secondsOf(ttl), isBlocked: false, timeToBlockExpire: 0 };
    }
  }

  private logOutage(error: unknown): void {
    const now = Date.now();
    if (now - this.lastOutageLog < OUTAGE_LOG_INTERVAL_MS) return;
    this.lastOutageLog = now;
    this.logger.error(`Rate limiting is off: Redis unreachable (${error instanceof Error ? error.message : String(error)})`);
  }
}
