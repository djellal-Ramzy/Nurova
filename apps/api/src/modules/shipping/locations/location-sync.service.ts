import { ConflictException, Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@nuvora/database';
import type { ValidatedEnvironment } from '../../../config/env.config.js';
import { PrismaService } from '../../../database/prisma.service.js';
import type { AuditActor } from '../../audit/audit.service.js';
import { OutboxHandler, type OutboxMessage, type OutboxMessageHandler } from '../../outbox/outbox-handler.js';
import { SyncRunsService } from '../sync/sync-runs.service.js';
import { ConnectionContextFactory, type ConnectionRow } from '../connections/connection-context.factory.js';
import type { ProviderLocations } from '../core/provider-adapter.js';
import { ProviderRegistry } from '../core/provider-registry.js';
import { buildReference, matchLocation, type LocationMatch } from './location-matcher.js';

type Tx = Prisma.TransactionClient;

export const SYNC_LOCATIONS_TOPIC = 'shipping.sync_locations';

const MS_PER_MINUTE = 60_000;
/** A connection with a location API is refreshed this often. */
const RESYNC_AFTER_HOURS = 24;
const APPLY_TIMEOUT_MS = 120_000;
const MAX_UNMATCHED_SAMPLES = 20;
const DEFAULT_PROVIDER_ERROR = 'The provider could not be reached';

export type SyncCounts = {
  matchedByCode: number;
  suggested: number;
  unmatched: number;
  unmatchedSamples: { code: string; name: string | null }[];
  stopDesks: number;
  stopDesksSkipped: number;
  deactivatedLocations: number;
  deactivatedStopDesks: number;
};

type Matched = { location: ProviderLocations['locations'][number]; match: LocationMatch };

/**
 * Synchronises a connection's provider locations and stop desks onto
 * NUVORA's wilayas and communes (spec §8.6):
 * - fetch and validate everything first; then one transaction replaces the
 *   connection's provider-supplied rows — any failure leaves the last good
 *   data untouched and the run recorded as failed;
 * - official codes confirm a match, names only suggest one, unknown places
 *   are counted and reported, never created;
 * - staff decisions (rejected, or confirmed by a person) and coverage typed
 *   by hand survive every sync;
 * - places missing from a complete answer are switched off, never deleted.
 * Runs in the outbox (never inside a request), started by staff or on a schedule.
 */
@Injectable()
@OutboxHandler(SYNC_LOCATIONS_TOPIC)
export class LocationSyncService implements OutboxMessageHandler, OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(LocationSyncService.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly contexts: ConnectionContextFactory,
    private readonly registry: ProviderRegistry,
    private readonly runs: SyncRunsService,
    private readonly config: ConfigService<ValidatedEnvironment, true>,
  ) {}

  onApplicationBootstrap(): void {
    const minutes = this.config.get('SHIPPING_SYNC_INTERVAL_MINUTES', { infer: true });
    if (!minutes) return;
    this.timer = setInterval(() => void this.runSchedule(), minutes * MS_PER_MINUTE);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  /** Records a run and queues it; the outbox worker does the provider call. */
  async start(connectionId: string, trigger: 'manual' | 'schedule', actor: AuditActor | null): Promise<{ runId: string }> {
    this.assertSyncable(await this.contexts.load(connectionId));
    return this.runs.start({ connectionId, kind: 'locations', trigger, topic: SYNC_LOCATIONS_TOPIC, actor });
  }

  /** Outbox handler: one run, recorded as succeeded or failed (a failure is data, not a retry). */
  async handle(message: OutboxMessage): Promise<void> {
    const run = await this.runs.pending(message);
    if (!run) return;
    const fetched = await this.fetch(run.accountId);
    if (!fetched.ok) return this.runs.finish(run.id, 'failed', null, fetched.error);
    try {
      const counts = await this.prisma.$transaction((tx) => this.apply(tx, fetched.connection, run.id, fetched.value), { timeout: APPLY_TIMEOUT_MS });
      await this.runs.finish(run.id, 'succeeded', counts, null);
      if (counts.unmatched > 0) await this.alertUnmatched(fetched.connection, counts);
    } catch (error: unknown) {
      this.logger.error(`Location sync ${run.id} failed while saving`, error instanceof Error ? error.stack : String(error));
      await this.runs.finish(run.id, 'failed', null, 'The synchronised data could not be saved; nothing was changed');
    }
  }

  /** Starts a run for every API connection whose last one is older than a day. */
  async scheduleDue(now: Date): Promise<number> {
    const connections = await this.prisma.deliveryProviderAccount.findMany({ where: { connectionMode: 'api', status: 'connected' }, include: { provider: true } });
    const due = await Promise.all(
      connections.map(async (connection) => {
        if (!this.supportsLocations(connection) || !(await this.runs.isDue(connection.id, 'locations', RESYNC_AFTER_HOURS, now))) return false;
        return this.start(connection.id, 'schedule', null).then(
          () => true,
          () => false,
        );
      }),
    );
    return due.filter(Boolean).length;
  }

  private supportsLocations(connection: ConnectionRow): boolean {
    const adapter = this.registry.adapterFor({ connectionMode: connection.connectionMode, provider: connection.provider });
    return Boolean(adapter?.getCapabilities().operations.getLocations);
  }

  private assertSyncable(connection: ConnectionRow): void {
    if (connection.status === 'disabled' || connection.status === 'disconnected') {
      throw new ConflictException({ message: `This connection is ${connection.status}`, code: 'connection_unavailable' });
    }
    if (!this.supportsLocations(connection)) {
      throw new ConflictException({ message: 'This provider offers no location list: enter its coverage by hand or import its file', code: 'unsupported' });
    }
  }

  private async fetch(connectionId: string): Promise<{ ok: true; connection: ConnectionRow; value: ProviderLocations } | { ok: false; error: string }> {
    try {
      const { connection, adapter, context } = await this.contexts.forCall(connectionId);
      const result = await adapter.getLocations(context);
      if (!result.ok) return { ok: false, error: result.error.message };
      if (result.value.locations.length === 0) return { ok: false, error: 'The provider returned no locations; the previous data was kept' };
      return { ok: true, connection, value: result.value };
    } catch (error: unknown) {
      this.logger.warn(`Location fetch for connection ${connectionId} failed: ${error instanceof Error ? error.message : String(error)}`);
      return { ok: false, error: DEFAULT_PROVIDER_ERROR };
    }
  }

  private async apply(tx: Tx, connection: ConnectionRow, runId: bigint, data: ProviderLocations): Promise<SyncCounts> {
    const [wilayas, communes] = await Promise.all([
      tx.wilaya.findMany({ select: { id: true, nameFr: true, nameAr: true } }),
      tx.commune.findMany({ select: { id: true, wilayaId: true, nameFr: true, nameAr: true } }),
    ]);
    const reference = buildReference(wilayas, communes);
    const matched: Matched[] = [];
    const unmatched: { code: string; name: string | null }[] = [];
    data.locations.forEach((location) => {
      const match = matchLocation(location, reference);
      if (match) matched.push({ location, match });
      else unmatched.push({ code: location.externalCommuneCode ?? location.externalWilayaCode, name: location.externalCommuneName ?? location.externalWilayaName });
    });

    await matched.reduce(async (previous, entry) => {
      await previous;
      await this.upsertMapping(tx, connection, runId, entry);
    }, Promise.resolve());
    const deactivatedLocations = await tx.providerLocationMapping.updateMany({
      where: { accountId: connection.id, source: 'provider_api', OR: [{ syncRunId: { not: runId } }, { syncRunId: null }] },
      data: { isDeliverable: false },
    });
    const desks = await this.applyStopDesks(tx, connection, runId, data.stopDesks, matched);
    return {
      matchedByCode: matched.filter((entry) => entry.match.method === 'code').length,
      suggested: matched.filter((entry) => entry.match.method === 'name_suggestion').length,
      unmatched: unmatched.length,
      unmatchedSamples: unmatched.slice(0, MAX_UNMATCHED_SAMPLES),
      ...desks,
      deactivatedLocations: deactivatedLocations.count,
    };
  }

  private async upsertMapping(tx: Tx, connection: ConnectionRow, runId: bigint, { location, match }: Matched): Promise<void> {
    const scope = { providerId: connection.providerId, accountId: connection.id, wilayaId: match.wilayaId, communeId: match.communeId };
    const existing = await tx.providerLocationMapping.findFirst({ where: scope });
    // Coverage typed by staff is theirs: a sync never overwrites it.
    if (existing?.source === 'manual') return;
    const staffDecided = existing !== null && (existing.status === 'rejected' || existing.confirmedById !== null);
    const data = {
      externalCode: location.externalCommuneCode ?? location.externalWilayaCode,
      externalName: location.externalCommuneName ?? location.externalWilayaName,
      source: 'provider_api',
      isDeliverable: location.deliverable,
      supportsHome: location.supportsHome,
      supportsStopDesk: location.supportsStopDesk,
      syncRunId: runId,
      syncedAt: new Date(),
      ...(staffDecided ? {} : { status: match.method === 'code' ? 'confirmed' : 'suggested', matchMethod: match.method }),
    };
    if (existing) await tx.providerLocationMapping.update({ where: { id: existing.id }, data });
    else await tx.providerLocationMapping.create({ data: { ...scope, ...data, status: match.method === 'code' ? 'confirmed' : 'suggested', matchMethod: match.method } });
  }

  private async applyStopDesks(
    tx: Tx,
    connection: ConnectionRow,
    runId: bigint,
    desks: ProviderLocations['stopDesks'],
    matched: readonly Matched[],
  ): Promise<Pick<SyncCounts, 'stopDesks' | 'stopDesksSkipped' | 'deactivatedStopDesks'>> {
    const wilayaOf = new Map(matched.map((entry) => [entry.location.externalWilayaCode, entry.match.wilayaId]));
    const communeOf = new Map(matched.flatMap((entry) => (entry.location.externalCommuneCode && entry.match.communeId ? [[entry.location.externalCommuneCode, entry.match.communeId] as const] : [])));
    const placed = desks.flatMap((desk) => {
      const wilayaId = wilayaOf.get(desk.externalWilayaCode);
      return wilayaId === undefined ? [] : [{ desk, wilayaId, communeId: desk.externalCommuneCode ? (communeOf.get(desk.externalCommuneCode) ?? null) : null }];
    });
    await placed.reduce(async (previous, { desk, wilayaId, communeId }) => {
      await previous;
      const scope = { providerId: connection.providerId, accountId: connection.id, externalId: desk.externalId };
      const data = { name: desk.name, address: desk.address, wilayaId, communeId, isActive: true, source: 'provider_api', syncRunId: runId, syncedAt: new Date() };
      const existing = await tx.stopDesk.findFirst({ where: scope, select: { id: true, source: true } });
      if (existing?.source === 'manual') return;
      if (existing) await tx.stopDesk.update({ where: { id: existing.id }, data });
      else await tx.stopDesk.create({ data: { ...scope, ...data } });
    }, Promise.resolve());
    const deactivated = await tx.stopDesk.updateMany({
      where: { accountId: connection.id, source: 'provider_api', OR: [{ syncRunId: { not: runId } }, { syncRunId: null }] },
      data: { isActive: false },
    });
    return { stopDesks: placed.length, stopDesksSkipped: desks.length - placed.length, deactivatedStopDesks: deactivated.count };
  }

  private async alertUnmatched(connection: ConnectionRow, counts: SyncCounts): Promise<void> {
    await this.prisma.adminNotification.create({
      data: {
        type: 'shipping_unmapped_locations',
        severity: 'warning',
        title: `${connection.provider.name}: ${counts.unmatched} location(s) match no wilaya or commune`,
        body: 'They are not offered at checkout until mapped. Review them in Settings → Shipping Providers.',
        entityType: 'shipping_connection',
        entityId: connection.id,
      },
    });
  }

  private async runSchedule(): Promise<void> {
    try {
      const started = await this.scheduleDue(new Date());
      if (started) this.logger.log(`Started ${started} scheduled location synchronisation(s)`);
    } catch (error: unknown) {
      this.logger.error('Location sync schedule failed', error instanceof Error ? error.stack : String(error));
    }
  }
}
