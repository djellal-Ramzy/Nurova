import { randomUUID } from 'node:crypto';
import { OutboxService } from '../src/modules/outbox/outbox.service.js';
import { OutboxWorker } from '../src/modules/outbox/outbox-worker.service.js';
import { PermanentOutboxError, type OutboxMessage } from '../src/modules/outbox/outbox-handler.js';
import { createTestApp, resetDatabase, type TestContext } from './support/harness.js';

const MS_PER_MINUTE = 60_000;
const FIRST_BACKOFF_MINUTES = 1;
const SECOND_BACKOFF_MINUTES = 5;
const MAX_ATTEMPTS = 3;
const PARALLEL_MESSAGES = 12;
const LEASE_MINUTES = 5;
const LATER_MINUTES = 30;
const HANDLER_DELAY_MS = 5;
const SECOND_ATTEMPT = 2;

const minutesAfter = (date: Date, minutes: number): Date => new Date(date.getTime() + minutes * MS_PER_MINUTE);

/** Side effects written with the business change and run afterwards, at least once, with back-off. */
describe('Outbox (e2e)', () => {
  let ctx: TestContext;
  let outbox: OutboxService;
  let worker: OutboxWorker;
  const seen: OutboxMessage[] = [];
  let behaviour: (message: OutboxMessage) => Promise<void> = async () => undefined;

  beforeAll(async () => {
    ctx = await createTestApp();
    outbox = ctx.app.get(OutboxService);
    worker = ctx.app.get(OutboxWorker);
    worker.registerHandler('test.topic', {
      handle: async (message) => {
        seen.push(message);
        await behaviour(message);
      },
    });
  });

  beforeEach(async () => {
    seen.length = 0;
    behaviour = async () => undefined;
    await resetDatabase(ctx.prisma);
  });

  afterAll(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.app.close();
  });

  const enqueue = (input: { dedupKey?: string; runAt?: Date; maxAttempts?: number } = {}) =>
    ctx.prisma.$transaction((tx) => outbox.enqueue(tx, { topic: 'test.topic', aggregateType: 'test', aggregateId: randomUUID(), payload: { n: 1 }, ...input }));

  const statusOf = async () => ctx.prisma.outboxMessage.findFirstOrThrow({ orderBy: { id: 'asc' } });

  it('runs the handler once and marks the message done', async () => {
    await enqueue();
    const now = new Date();
    expect(await worker.runDue(now)).toEqual({ done: 1, retried: 0, dead: 0 });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ topic: 'test.topic', aggregateType: 'test', payload: { n: 1 }, attempt: 1 });
    expect(await statusOf()).toMatchObject({ status: 'done', lockedUntil: null, lastError: null });
    expect(await worker.runDue(minutesAfter(now, LATER_MINUTES))).toEqual({ done: 0, retried: 0, dead: 0 });
  });

  it('a message enqueued in a rolled-back transaction never exists', async () => {
    await expect(
      ctx.prisma.$transaction(async (tx) => {
        await outbox.enqueue(tx, { topic: 'test.topic', aggregateType: 'test', aggregateId: randomUUID(), payload: {} });
        throw new Error('business change failed');
      }),
    ).rejects.toThrow('business change failed');
    await worker.runDue(new Date());
    expect(seen).toHaveLength(0);
    expect(await ctx.prisma.outboxMessage.count()).toBe(0);
  });

  it('a dedup key enqueues once', async () => {
    expect(await enqueue({ dedupKey: 'order:1:placed' })).toEqual({ enqueued: true });
    expect(await enqueue({ dedupKey: 'order:1:placed' })).toEqual({ enqueued: false });
    expect(await ctx.prisma.outboxMessage.count()).toBe(1);
  });

  it('waits until runAt', async () => {
    const now = new Date();
    await enqueue({ runAt: minutesAfter(now, LATER_MINUTES) });
    expect((await worker.runDue(now)).done).toBe(0);
    expect((await worker.runDue(minutesAfter(now, LATER_MINUTES))).done).toBe(1);
  });

  it('backs off after failures, then gives up with an admin alert', async () => {
    behaviour = async () => {
      throw new Error('carrier timeout');
    };
    await enqueue({ maxAttempts: MAX_ATTEMPTS });
    const start = new Date();

    expect(await worker.runDue(start)).toEqual({ done: 0, retried: 1, dead: 0 });
    expect(await statusOf()).toMatchObject({ status: 'pending', attemptCount: 1, lastError: 'carrier timeout', nextAttemptAt: minutesAfter(start, FIRST_BACKOFF_MINUTES) });
    expect((await worker.runDue(start)).retried).toBe(0); // not due yet

    const second = minutesAfter(start, FIRST_BACKOFF_MINUTES);
    expect((await worker.runDue(second)).retried).toBe(1);
    expect((await statusOf()).nextAttemptAt).toEqual(minutesAfter(second, SECOND_BACKOFF_MINUTES));

    expect(await worker.runDue(minutesAfter(second, SECOND_BACKOFF_MINUTES))).toEqual({ done: 0, retried: 0, dead: 1 });
    expect(await statusOf()).toMatchObject({ status: 'dead', attemptCount: MAX_ATTEMPTS });
    const alert = await ctx.prisma.adminNotification.findFirstOrThrow({ where: { entityType: 'outbox_message' } });
    expect(alert).toMatchObject({ severity: 'critical', entityId: String((await statusOf()).id) });
    expect(seen).toHaveLength(MAX_ATTEMPTS);
  });

  it('a permanent error gives up at once', async () => {
    behaviour = async () => {
      throw new PermanentOutboxError('provider rejected the request');
    };
    await enqueue();
    expect(await worker.runDue(new Date())).toEqual({ done: 0, retried: 0, dead: 1 });
  });

  it('a message without a handler waits and is retried (rolling deploys)', async () => {
    await ctx.prisma.$transaction((tx) => outbox.enqueue(tx, { topic: 'not.yet.deployed', aggregateType: 'test', aggregateId: randomUUID(), payload: {} }));
    expect(await worker.runDue(new Date())).toEqual({ done: 0, retried: 1, dead: 0 });
  });

  it('two workers running at once never run the same message', async () => {
    behaviour = async () => new Promise((resolve) => setTimeout(resolve, HANDLER_DELAY_MS));
    await Promise.all(Array.from({ length: PARALLEL_MESSAGES }, () => enqueue()));
    const now = new Date();
    const [a, b] = await Promise.all([worker.runDue(now), worker.runDue(now)]);
    expect(a.done + b.done).toBe(PARALLEL_MESSAGES);
    expect(new Set(seen.map((message) => message.id)).size).toBe(PARALLEL_MESSAGES);
    expect(seen).toHaveLength(PARALLEL_MESSAGES);
  });

  it('a message held by a crashed worker is claimed again once its lease ends', async () => {
    await enqueue();
    const now = new Date();
    await ctx.prisma.outboxMessage.updateMany({ data: { status: 'processing', lockedUntil: minutesAfter(now, LEASE_MINUTES), attemptCount: 1 } });
    expect((await worker.runDue(now)).done).toBe(0);
    expect((await worker.runDue(minutesAfter(now, LEASE_MINUTES + 1))).done).toBe(1);
    expect(seen[0]?.attempt).toBe(SECOND_ATTEMPT);
  });
});
