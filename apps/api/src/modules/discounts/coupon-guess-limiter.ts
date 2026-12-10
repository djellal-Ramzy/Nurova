import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { ThrottlerStorageService, type ThrottlerStorage } from '@nestjs/throttler';
import { RATE_LIMIT_STORAGE } from '../../common/security/rate-limit-storage.module.js';

/** Unknown codes one IP may try in a window before every code it sends is ignored (spec §6.4). */
export const COUPON_GUESS_LIMIT = 10;
export const COUPON_GUESS_WINDOW_MS = 600_000;
const THROTTLER_NAME = 'coupon-guess';
const SEEN_NAME = 'coupon-guess-seen';
const NO_BLOCK = 0;
const MS_PER_SECOND = 1000;

/**
 * Stops code guessing: after COUPON_GUESS_LIMIT unknown codes from one IP
 * in the window, codes from that IP are treated as unknown, valid ones
 * included, so the answer stops telling a guesser anything.
 *
 * Counts go to the shared rate-limit store (Redis when configured, else the
 * library's in-memory store). The block is remembered on this instance until
 * the window ends; another instance learns it at its next miss from that IP.
 */
@Injectable()
export class CouponGuessLimiter implements OnApplicationShutdown {
  private readonly storage: ThrottlerStorage;
  /** The in-memory fallback; its sweep timer starts only when used, and stops on shutdown. */
  private readonly fallback = new ThrottlerStorageService();
  private readonly blockedUntil = new Map<string, number>();

  constructor(@Inject(RATE_LIMIT_STORAGE) shared: ThrottlerStorage | null) {
    this.storage = shared ?? this.fallback;
  }

  onApplicationShutdown(): void {
    this.fallback.onApplicationShutdown();
  }

  /** False while this IP is blocked: its codes are ignored. */
  async allow(ipHash: string): Promise<boolean> {
    const until = this.blockedUntil.get(ipHash);
    if (until === undefined) return true;
    if (until > Date.now()) return false;
    this.blockedUntil.delete(ipHash);
    return true;
  }

  /**
   * Counts one unknown code. Only distinct codes count: the checkout re-quotes
   * the same typo on every address change, which is not guessing. The
   * limit-th distinct code starts the block.
   */
  async recordMiss(ipHash: string, code: string): Promise<void> {
    const seen = await this.storage.increment(`${ipHash}:${code}`, COUPON_GUESS_WINDOW_MS, Number.MAX_SAFE_INTEGER, NO_BLOCK, SEEN_NAME);
    if (seen.totalHits > 1) return;
    const record = await this.storage.increment(ipHash, COUPON_GUESS_WINDOW_MS, COUPON_GUESS_LIMIT, NO_BLOCK, THROTTLER_NAME);
    if (record.totalHits < COUPON_GUESS_LIMIT) return;
    this.blockedUntil.set(ipHash, Date.now() + record.timeToExpire * MS_PER_SECOND);
  }
}
