import { Injectable } from '@nestjs/common';
import type { Prisma } from '@nuvora/database';

export type OutboxInput = {
  topic: string;
  /** What the message is about, e.g. "order" + its id. */
  aggregateType: string;
  aggregateId: string;
  payload: Prisma.InputJsonValue;
  /** Enqueues at most once per key (e.g. "order:<id>:placed"); later calls are ignored. */
  dedupKey?: string;
  /** Not before this time (default: now). */
  runAt?: Date;
  /** Runs before giving up (default 8, the column default). */
  maxAttempts?: number;
};

/**
 * Writes side effects (carrier calls, notifications, follow-up checks) in
 * the same transaction as the business change: they exist only if that
 * change commits, and the worker runs them afterwards — never inside the
 * transaction.
 */
@Injectable()
export class OutboxService {
  /** `enqueued: false` when a message with the same dedup key already exists. */
  async enqueue(tx: Prisma.TransactionClient, input: OutboxInput): Promise<{ enqueued: boolean }> {
    const { count } = await tx.outboxMessage.createMany({
      data: [
        {
          topic: input.topic,
          aggregateType: input.aggregateType,
          aggregateId: input.aggregateId,
          payload: input.payload,
          dedupKey: input.dedupKey ?? null,
          // The worker compares due times with the application clock: set them with the same clock,
          // not the database default (the two drift by milliseconds, enough to skip a fresh message).
          nextAttemptAt: input.runAt ?? new Date(),
          ...(input.maxAttempts ? { maxAttempts: input.maxAttempts } : {}),
        },
      ],
      skipDuplicates: true,
    });
    return { enqueued: count === 1 };
  }
}
