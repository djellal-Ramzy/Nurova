import { RedisThrottlerStorage, type RateLimitRedis } from './redis-throttler-storage.js';

const WINDOW_MS = 60_000;
const WINDOW_SECONDS = 60;
const BLOCK_MS = 30_000;
const BLOCK_SECONDS = 30;
const LIMIT = 3;
const STEP_MS = 10_000;
const STEP_SECONDS = 10;
const TWO = 2;
/** Redis PTTL answers: key missing, key without expiry. */
const PTTL_MISSING = -2;
const PTTL_PERSISTENT = -1;

/** In-memory Redis with expiry, enough for INCR / PEXPIRE NX / PTTL / SET PX NX (the clock is the test's). */
class FakeRedis implements RateLimitRedis {
  now = 0;
  down = false;
  private readonly values = new Map<string, { value: number; expiresAt: number | null }>();

  private live(key: string) {
    const entry = this.values.get(key);
    if (entry && entry.expiresAt !== null && entry.expiresAt <= this.now) this.values.delete(key);
    return this.values.get(key);
  }

  private check(): void {
    if (this.down) throw new Error('connect ECONNREFUSED 127.0.0.1:6379');
  }

  async pttl(key: string): Promise<number> {
    this.check();
    const entry = this.live(key);
    if (!entry) return PTTL_MISSING;
    return entry.expiresAt === null ? PTTL_PERSISTENT : entry.expiresAt - this.now;
  }

  multi() {
    const steps: (() => unknown)[] = [];
    const chain = {
      incr: (key: string) => {
        steps.push(() => {
          const entry = this.live(key) ?? { value: 0, expiresAt: null };
          entry.value += 1;
          this.values.set(key, entry);
          return entry.value;
        });
        return chain;
      },
      pexpire: (key: string, milliseconds: number) => {
        steps.push(() => {
          const entry = this.live(key);
          if (!entry || entry.expiresAt !== null) return 0;
          entry.expiresAt = this.now + milliseconds;
          return 1;
        });
        return chain;
      },
      pttl: (key: string) => {
        steps.push(() => {
          const entry = this.live(key);
          return entry?.expiresAt ? entry.expiresAt - this.now : PTTL_PERSISTENT;
        });
        return chain;
      },
      exec: async (): Promise<[Error | null, unknown][] | null> => {
        this.check();
        return steps.map((step) => [null, step()]);
      },
    };
    return chain;
  }

  async set(key: string, _value: string, _unit: 'PX', milliseconds: number): Promise<unknown> {
    this.check();
    if (this.live(key)) return null;
    this.values.set(key, { value: 1, expiresAt: this.now + milliseconds });
    return 'OK';
  }
}

describe('RedisThrottlerStorage', () => {
  const setup = () => {
    const redis = new FakeRedis();
    return { redis, storage: new RedisThrottlerStorage(redis) };
  };

  it('counts hits in one window per key, shared by every instance', async () => {
    const { redis, storage } = setup();
    const other = new RedisThrottlerStorage(redis);
    expect(await storage.increment('ip-a', WINDOW_MS, LIMIT, 0, 'api')).toEqual({ totalHits: 1, timeToExpire: WINDOW_SECONDS, isBlocked: false, timeToBlockExpire: 0 });
    redis.now += STEP_MS;
    expect(await other.increment('ip-a', WINDOW_MS, LIMIT, 0, 'api')).toMatchObject({ totalHits: TWO, timeToExpire: WINDOW_SECONDS - STEP_SECONDS, isBlocked: false });
    expect(await storage.increment('ip-b', WINDOW_MS, LIMIT, 0, 'api')).toMatchObject({ totalHits: 1 });
    expect(await storage.increment('ip-a', WINDOW_MS, LIMIT, 0, 'auth')).toMatchObject({ totalHits: 1 });
  });

  it('over the limit: blocked for the block duration, then a fresh window', async () => {
    const { redis, storage } = setup();
    await storage.increment('ip', WINDOW_MS, LIMIT, BLOCK_MS, 'api');
    await storage.increment('ip', WINDOW_MS, LIMIT, BLOCK_MS, 'api');
    await storage.increment('ip', WINDOW_MS, LIMIT, BLOCK_MS, 'api');
    expect(await storage.increment('ip', WINDOW_MS, LIMIT, BLOCK_MS, 'api')).toMatchObject({ isBlocked: true, timeToBlockExpire: BLOCK_SECONDS });
    redis.now += STEP_MS;
    expect(await storage.increment('ip', WINDOW_MS, LIMIT, BLOCK_MS, 'api')).toMatchObject({ isBlocked: true, timeToBlockExpire: BLOCK_SECONDS - STEP_SECONDS });
    redis.now += WINDOW_MS;
    expect(await storage.increment('ip', WINDOW_MS, LIMIT, BLOCK_MS, 'api')).toEqual({ totalHits: 1, timeToExpire: WINDOW_SECONDS, isBlocked: false, timeToBlockExpire: 0 });
  });

  it('no block duration: blocked until the window ends', async () => {
    const { storage } = setup();
    await Promise.all(Array.from({ length: LIMIT }, () => storage.increment('ip', WINDOW_MS, LIMIT, 0, 'api')));
    expect(await storage.increment('ip', WINDOW_MS, LIMIT, 0, 'api')).toMatchObject({ isBlocked: true, timeToBlockExpire: WINDOW_SECONDS });
  });

  it('Redis unreachable: the request goes through (and is not counted)', async () => {
    const { redis, storage } = setup();
    redis.down = true;
    expect(await storage.increment('ip', WINDOW_MS, LIMIT, 0, 'api')).toEqual({ totalHits: 0, timeToExpire: WINDOW_SECONDS, isBlocked: false, timeToBlockExpire: 0 });
  });
});
