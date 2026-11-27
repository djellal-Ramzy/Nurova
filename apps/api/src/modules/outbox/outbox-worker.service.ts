import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DiscoveryService } from '@nestjs/core';
import type { Prisma } from '@nuvora/database';
import type { ValidatedEnvironment } from '../../config/env.config.js';
import { PrismaService } from '../../database/prisma.service.js';
import { OutboxHandler, PermanentOutboxError, type OutboxMessage, type OutboxMessageHandler } from './outbox-handler.js';

export type OutboxRunResult = { done: number; retried: number; dead: number };
type Outcome = keyof OutboxRunResult;

const MS_PER_SECOND = 1_000;
const MS_PER_MINUTE = 60_000;
const ONE_MINUTE = 1;
const FIVE_MINUTES = 5;
const QUARTER_HOUR = 15;
const ONE_HOUR = 60;
const FOUR_HOURS = 240;
/** Wait after failure 1, 2, 3, 4, 5; later failures wait as long as the last. */
const BACKOFF_MINUTES = [ONE_MINUTE, FIVE_MINUTES, QUARTER_HOUR, ONE_HOUR, FOUR_HOURS] as const;
const LONGEST_BACKOFF_MINUTES = BACKOFF_MINUTES[BACKOFF_MINUTES.length - 1];
/** A claimed message is the worker's for this long; after that another instance may take it. */
const LEASE_MINUTES = 5;
const BATCH_SIZE = 20;
const MAX_ERROR_LENGTH = 500;

type ClaimedRow = {
  id: bigint;
  topic: string;
  aggregateType: string;
  aggregateId: string;
  payload: Prisma.JsonValue;
  attemptCount: number;
  maxAttempts: number;
};

const backoffAfter = (attempt: number): number => BACKOFF_MINUTES[attempt - 1] ?? LONGEST_BACKOFF_MINUTES;

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error)).slice(0, MAX_ERROR_LENGTH);

/**
 * Runs the transactional outbox. Rows are claimed with FOR UPDATE SKIP
 * LOCKED and leased for LEASE_MINUTES, so several API instances can run it
 * at once without running a message twice in the normal case; a message
 * held by a crashed worker is claimed again when its lease ends. Failures
 * back off (1, 5, 15, 60, 240 min, then every 240 min) until max_attempts,
 * then the message is dead and staff get a critical alert.
 *
 * Raw SQL with JS dates is correct because the database runs in UTC
 * (migration 0007).
 */
@Injectable()
export class OutboxWorker implements OnModuleInit, OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(OutboxWorker.name);
  private readonly handlers = new Map<string, OutboxMessageHandler>();
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly discovery: DiscoveryService,
    private readonly config: ConfigService<ValidatedEnvironment, true>,
  ) {}

  onModuleInit(): void {
    this.discovery.getProviders({ metadataKey: OutboxHandler.KEY }).forEach((wrapper) => {
      const topic = this.discovery.getMetadataByDecorator(OutboxHandler, wrapper);
      if (topic && wrapper.instance) this.registerHandler(topic, wrapper.instance as OutboxMessageHandler);
    });
  }

  onApplicationBootstrap(): void {
    const seconds = this.config.get('OUTBOX_INTERVAL_SECONDS', { infer: true });
    if (!seconds) return;
    this.timer = setInterval(() => void this.runScheduled(), seconds * MS_PER_SECOND);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  /** One handler per topic; a second one is a wiring mistake and stops the start-up. */
  registerHandler(topic: string, handler: OutboxMessageHandler): void {
    if (this.handlers.has(topic)) throw new Error(`Two outbox handlers for topic "${topic}"`);
    this.handlers.set(topic, handler);
  }

  /** Claims and runs the messages due at `now`, one after the other. */
  async runDue(now: Date): Promise<OutboxRunResult> {
    const rows = await this.claim(now);
    const outcomes = await rows.reduce<Promise<Outcome[]>>(async (previous, row) => [...(await previous), await this.run(row, now)], Promise.resolve([]));
    return {
      done: outcomes.filter((outcome) => outcome === 'done').length,
      retried: outcomes.filter((outcome) => outcome === 'retried').length,
      dead: outcomes.filter((outcome) => outcome === 'dead').length,
    };
  }

  private async claim(now: Date): Promise<ClaimedRow[]> {
    const leaseEnd = new Date(now.getTime() + LEASE_MINUTES * MS_PER_MINUTE);
    return this.prisma.$queryRaw<ClaimedRow[]>`
      UPDATE outbox_messages
         SET status = 'processing', locked_until = ${leaseEnd}, attempt_count = attempt_count + 1
       WHERE id IN (
             SELECT id FROM outbox_messages
              WHERE (status = 'pending' AND next_attempt_at <= ${now})
                 OR (status = 'processing' AND locked_until < ${now})
              ORDER BY next_attempt_at, id
              LIMIT ${BATCH_SIZE}
                FOR UPDATE SKIP LOCKED)
      RETURNING id, topic, aggregate_type AS "aggregateType", aggregate_id::text AS "aggregateId",
                payload, attempt_count AS "attemptCount", max_attempts AS "maxAttempts"`;
  }

  private async run(row: ClaimedRow, now: Date): Promise<Outcome> {
    const handler = this.handlers.get(row.topic);
    try {
      // No handler yet: an instance from before a deploy claimed a newer topic. Retry rather than lose it.
      if (!handler) throw new Error(`No handler for topic "${row.topic}"`);
      await handler.handle(this.toMessage(row));
      await this.finish(row, { status: 'done', processedAt: new Date(), lockedUntil: null, lastError: null });
      return 'done';
    } catch (error: unknown) {
      return this.fail(row, error, now);
    }
  }

  private async fail(row: ClaimedRow, error: unknown, now: Date): Promise<Outcome> {
    const lastError = errorText(error);
    if (error instanceof PermanentOutboxError || row.attemptCount >= row.maxAttempts) {
      await this.giveUp(row, lastError);
      return 'dead';
    }
    const nextAttemptAt = new Date(now.getTime() + backoffAfter(row.attemptCount) * MS_PER_MINUTE);
    await this.finish(row, { status: 'pending', nextAttemptAt, lockedUntil: null, lastError });
    return 'retried';
  }

  private async giveUp(row: ClaimedRow, lastError: string): Promise<void> {
    this.logger.error(`Outbox message ${row.id} (${row.topic}) given up after ${row.attemptCount} attempt(s): ${lastError}`);
    await this.prisma.$transaction([
      this.prisma.outboxMessage.updateMany({
        where: { id: row.id, status: 'processing', attemptCount: row.attemptCount },
        data: { status: 'dead', lockedUntil: null, lastError },
      }),
      this.prisma.adminNotification.create({
        data: {
          type: 'background_task_failed',
          severity: 'critical',
          title: `Background task failed: ${row.topic}`,
          body: lastError,
          entityType: 'outbox_message',
          entityId: String(row.id),
        },
      }),
    ]);
  }

  /** Only while this run still owns the row: a reclaimed row (lease expired) belongs to the newer run. */
  private async finish(row: ClaimedRow, data: Prisma.OutboxMessageUpdateManyMutationInput): Promise<void> {
    await this.prisma.outboxMessage.updateMany({ where: { id: row.id, status: 'processing', attemptCount: row.attemptCount }, data });
  }

  private toMessage(row: ClaimedRow): OutboxMessage {
    return {
      id: String(row.id),
      topic: row.topic,
      aggregateType: row.aggregateType,
      aggregateId: row.aggregateId,
      payload: row.payload,
      attempt: row.attemptCount,
    };
  }

  /** Never overlaps itself within one instance; other instances are kept apart by SKIP LOCKED. */
  private async runScheduled(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const result = await this.runDue(new Date());
      if (result.done || result.dead) this.logger.log(`Outbox: ${result.done} done, ${result.retried} retried, ${result.dead} given up`);
    } catch (error: unknown) {
      this.logger.error('Outbox run failed', error instanceof Error ? error.stack : String(error));
    } finally {
      this.running = false;
    }
  }
}
