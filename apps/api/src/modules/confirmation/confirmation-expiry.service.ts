import { HttpException, Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@nuvora/database';
import type { ValidatedEnvironment } from '../../config/env.config.js';
import { PrismaService } from '../../database/prisma.service.js';
import { OrderTransitionService } from '../orders/order-transition.service.js';
import { SettingsService } from '../settings/settings.service.js';

type Tx = Prisma.TransactionClient;

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
/** Orders expired per round; the next round takes the rest. */
const BATCH_SIZE = 200;
const TRANSACTION_TIMEOUT_MS = 15_000;
const FIRST_RUN_DELAY_MS = 90_000;

export type ExpiryResult = { expired: number; skipped: number };

/**
 * Expiry of unconfirmed orders (spec §7.5): T3 `unreachable` (system) for
 * orders still awaiting confirmation (held ones included) placed more than
 * `confirmation.expiryHours` ago with no callback scheduled in the future.
 * Each order is re-checked under its row lock before the transition, and the
 * transition itself only starts from awaiting_confirmation, so an order
 * confirmed (or given a callback) in the meantime is never cancelled.
 * Confirmed, preparing or shipped orders never expire.
 * Runs every MAINTENANCE_INTERVAL_MINUTES (0 disables the schedule). Several
 * instances may run it at once: the row lock and re-check make each order's
 * expiry happen at most once.
 */
@Injectable()
export class ConfirmationExpiryService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(ConfirmationExpiryService.name);
  private timer: NodeJS.Timeout | undefined;
  private firstRun: NodeJS.Timeout | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly transitions: OrderTransitionService,
    private readonly config: ConfigService<ValidatedEnvironment, true>,
  ) {}

  onApplicationBootstrap(): void {
    const minutes = this.config.get('MAINTENANCE_INTERVAL_MINUTES', { infer: true });
    if (!minutes) return;
    this.firstRun = setTimeout(() => void this.runScheduled(), FIRST_RUN_DELAY_MS);
    this.timer = setInterval(() => void this.runScheduled(), minutes * MS_PER_MINUTE);
    this.firstRun.unref();
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearTimeout(this.firstRun);
    clearInterval(this.timer);
  }

  async run(now: Date): Promise<ExpiryResult> {
    const { expiryHours } = await this.settings.get('confirmation');
    const cutoff = new Date(now.getTime() - expiryHours * MS_PER_HOUR);
    const candidates = await this.prisma.order.findMany({
      where: { status: 'awaiting_confirmation', createdAt: { lt: cutoff }, OR: [{ callbackAt: null }, { callbackAt: { lte: now } }] },
      orderBy: { createdAt: 'asc' },
      take: BATCH_SIZE,
      select: { id: true },
    });
    const outcomes = await candidates.reduce<Promise<boolean[]>>(async (previous, { id }) => [...(await previous), await this.expire(id, cutoff, now, expiryHours)], Promise.resolve([]));
    const expired = outcomes.filter(Boolean).length;
    return { expired, skipped: outcomes.length - expired };
  }

  private async expire(orderId: string, cutoff: Date, now: Date, expiryHours: number): Promise<boolean> {
    try {
      return await this.prisma.$transaction(async (tx) => this.expireWith(tx, orderId, cutoff, now, expiryHours), { timeout: TRANSACTION_TIMEOUT_MS });
    } catch (error: unknown) {
      // Changed meanwhile (stale_order, transition_not_allowed): left alone.
      if (error instanceof HttpException) return false;
      throw error;
    }
  }

  /** Compare-and-set: the conditions are checked again under the row lock. */
  private async expireWith(tx: Tx, orderId: string, cutoff: Date, now: Date, expiryHours: number): Promise<boolean> {
    const [order] = await tx.$queryRaw<{ status: string; created_at: Date; callback_at: Date | null }[]>`
      SELECT status, created_at, callback_at FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    if (!order || order.status !== 'awaiting_confirmation' || order.created_at >= cutoff) return false;
    if (order.callback_at && order.callback_at > now) return false;
    const result = await this.transitions.apply({ orderId, action: 'cancel', actor: { type: 'system' }, reasonCode: 'unreachable', metadata: { expiry: { expiryHours } } }, tx);
    return result.applied;
  }

  private async runScheduled(): Promise<void> {
    try {
      const { expired } = await this.run(new Date());
      if (expired > 0) this.logger.log(`Cancelled ${expired} orders left unconfirmed past the expiry`);
    } catch (error: unknown) {
      this.logger.error('Confirmation expiry failed', error instanceof Error ? error.stack : String(error));
    }
  }
}
