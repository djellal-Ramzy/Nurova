import { ConflictException, Injectable } from '@nestjs/common';
import type { SyncRunKind } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { PrismaService } from '../../../database/prisma.service.js';
import { AuditService, type AuditActor } from '../../audit/audit.service.js';
import { OutboxService } from '../../outbox/outbox.service.js';

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
/** A run still "running" after this long belongs to a crashed worker. */
const STALE_RUN_MINUTES = 30;
const MAX_ERROR_LENGTH = 500;

export type SyncTrigger = 'manual' | 'schedule' | 'file_import';

export type StartSync = { connectionId: string; kind: SyncRunKind; trigger: SyncTrigger; topic: string; actor: AuditActor | null };

/**
 * The bookkeeping every synchronisation shares (locations, rates, file
 * imports): one run at a time per connection and kind, a recorded run, the
 * job queued in the outbox, an audit row when staff start it, and the
 * outcome written back. A failed run is data shown to staff, not a retry.
 */
@Injectable()
export class SyncRunsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
  ) {}

  async start(request: StartSync): Promise<{ runId: string }> {
    const { connectionId, kind } = request;
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`nuvora:sync:${kind}:${connectionId}`}))`;
      const running = await tx.shippingSyncRun.findFirst({
        where: { accountId: connectionId, kind, status: 'running', startedAt: { gt: new Date(Date.now() - STALE_RUN_MINUTES * MS_PER_MINUTE) } },
        select: { id: true },
      });
      if (running) throw new ConflictException({ message: 'A synchronisation is already running', code: 'sync_running' });
      const run = await tx.shippingSyncRun.create({ data: { accountId: connectionId, kind, trigger: request.trigger }, select: { id: true } });
      const runId = String(run.id);
      await this.outbox.enqueue(tx, { topic: request.topic, aggregateType: 'shipping_connection', aggregateId: connectionId, payload: { runId }, dedupKey: `sync-${kind}:${runId}`, maxAttempts: 1 });
      if (request.actor) {
        await this.audit.record({ ...request.actor, action: 'shipping.sync_started', entityType: 'shipping_connection', entityId: connectionId, after: { kind, runId } }, tx);
      }
      return { runId };
    });
  }

  /** The run named by an outbox message, if it still waits to be done. */
  async pending(message: { payload: unknown }): Promise<{ id: bigint; accountId: string } | null> {
    const runId = BigInt((message.payload as { runId: string }).runId);
    const run = await this.prisma.shippingSyncRun.findUnique({ where: { id: runId }, select: { id: true, accountId: true, status: true } });
    return run?.status === 'running' ? { id: run.id, accountId: run.accountId } : null;
  }

  async finish(runId: bigint, status: 'succeeded' | 'failed', counts: object | null, error: string | null): Promise<void> {
    await this.prisma.shippingSyncRun.update({
      where: { id: runId },
      data: { status, finishedAt: new Date(), counts: counts ? (counts as Prisma.InputJsonValue) : Prisma.DbNull, error: error?.slice(0, MAX_ERROR_LENGTH) ?? null },
    });
  }

  /** Whether a connection had no run of this kind within the period (scheduled syncs). */
  async isDue(connectionId: string, kind: SyncRunKind, everyHours: number, now: Date): Promise<boolean> {
    const recent = await this.prisma.shippingSyncRun.findFirst({ where: { accountId: connectionId, kind, startedAt: { gt: new Date(now.getTime() - everyHours * MS_PER_HOUR) } }, select: { id: true } });
    return recent === null;
  }
}
