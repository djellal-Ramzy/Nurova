import { ConflictException, Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@nuvora/database';
import type { ValidatedEnvironment } from '../../../config/env.config.js';
import { PrismaService } from '../../../database/prisma.service.js';
import type { AuditActor } from '../../audit/audit.service.js';
import { OutboxHandler, type OutboxMessage, type OutboxMessageHandler } from '../../outbox/outbox-handler.js';
import { SettingsService } from '../../settings/settings.service.js';
import { ConnectionContextFactory, type ConnectionRow } from '../connections/connection-context.factory.js';
import type { ProviderRate } from '../core/provider-adapter.js';
import { ProviderRegistry } from '../core/provider-registry.js';
import { SyncRunsService } from '../sync/sync-runs.service.js';

type Tx = Prisma.TransactionClient;

export const SYNC_RATES_TOPIC = 'shipping.sync_rates';

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
/** Rates are refreshed daily, well inside the 7-day default freshness. */
const RESYNC_AFTER_HOURS = 24;
const APPLY_TIMEOUT_MS = 120_000;
const DEFAULT_PROVIDER_ERROR = 'The provider could not be reached';

export type RateSyncCounts = { saved: number; unresolved: number; keptManual: number; deactivated: number };

/**
 * Synchronises a connection's rates from its provider (spec §8.6), with the
 * same rules as locations: fetch and validate first, one transaction, a
 * failure or an empty answer keeps the previous rates. A rate's wilaya comes
 * from its official code or a confirmed wilaya mapping — never guessed.
 * Rates typed by hand for the same scope win over the provider's. The
 * customer fee of a synchronised rate is the provider's price (no markup).
 */
@Injectable()
@OutboxHandler(SYNC_RATES_TOPIC)
export class RateSyncService implements OutboxMessageHandler, OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(RateSyncService.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly contexts: ConnectionContextFactory,
    private readonly registry: ProviderRegistry,
    private readonly runs: SyncRunsService,
    private readonly settings: SettingsService,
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

  async start(connectionId: string, trigger: 'manual' | 'schedule', actor: AuditActor | null): Promise<{ runId: string }> {
    this.assertSyncable(await this.contexts.load(connectionId));
    return this.runs.start({ connectionId, kind: 'rates', trigger, topic: SYNC_RATES_TOPIC, actor });
  }

  async handle(message: OutboxMessage): Promise<void> {
    const run = await this.runs.pending(message);
    if (!run) return;
    const fetched = await this.fetch(run.accountId);
    if (!fetched.ok) return this.runs.finish(run.id, 'failed', null, fetched.error);
    try {
      const counts = await this.prisma.$transaction((tx) => this.apply(tx, fetched.connection, run.id, fetched.rates), { timeout: APPLY_TIMEOUT_MS });
      await this.runs.finish(run.id, 'succeeded', counts, null);
    } catch (error: unknown) {
      this.logger.error(`Rate sync ${run.id} failed while saving`, error instanceof Error ? error.stack : String(error));
      await this.runs.finish(run.id, 'failed', null, 'The synchronised rates could not be saved; nothing was changed');
    }
  }

  async scheduleDue(now: Date): Promise<number> {
    const connections = await this.prisma.deliveryProviderAccount.findMany({ where: { connectionMode: 'api', status: 'connected' }, include: { provider: true } });
    const started = await Promise.all(
      connections.map(async (connection) => {
        if (!this.supportsRates(connection) || !(await this.runs.isDue(connection.id, 'rates', RESYNC_AFTER_HOURS, now))) return false;
        return this.start(connection.id, 'schedule', null).then(
          () => true,
          () => false,
        );
      }),
    );
    return started.filter(Boolean).length;
  }

  private supportsRates(connection: ConnectionRow): boolean {
    const adapter = this.registry.adapterFor({ connectionMode: connection.connectionMode, provider: connection.provider });
    return Boolean(adapter?.getCapabilities().operations.getRates);
  }

  private assertSyncable(connection: ConnectionRow): void {
    if (connection.status === 'disabled' || connection.status === 'disconnected') {
      throw new ConflictException({ message: `This connection is ${connection.status}`, code: 'connection_unavailable' });
    }
    if (!this.supportsRates(connection)) {
      throw new ConflictException({ message: 'This provider offers no rate list: enter its rates by hand or import its file', code: 'unsupported' });
    }
  }

  private async fetch(connectionId: string): Promise<{ ok: true; connection: ConnectionRow; rates: readonly ProviderRate[] } | { ok: false; error: string }> {
    try {
      const { connection, adapter, context } = await this.contexts.forCall(connectionId);
      const { defaultParcelWeightGrams } = await this.settings.get('shipping');
      const origin = connection.fromWilayaId === null ? null : String(connection.fromWilayaId);
      const result = await adapter.getRates(context, { fromWilayaCode: origin, toWilayaCode: null, toCommuneCode: null, weightGrams: defaultParcelWeightGrams });
      if (!result.ok) return { ok: false, error: result.error.message };
      if (result.value.length === 0) return { ok: false, error: 'The provider returned no rates; the previous rates were kept' };
      return { ok: true, connection, rates: result.value };
    } catch (error: unknown) {
      this.logger.warn(`Rate fetch for connection ${connectionId} failed: ${error instanceof Error ? error.message : String(error)}`);
      return { ok: false, error: DEFAULT_PROVIDER_ERROR };
    }
  }

  private async apply(tx: Tx, connection: ConnectionRow, runId: bigint, rates: readonly ProviderRate[]): Promise<RateSyncCounts> {
    const now = new Date();
    const { rateMaxAgeHours } = await this.settings.get('shipping');
    const wilayaOf = await this.wilayaResolver(tx, connection.id);
    const resolved = rates.flatMap((rate) => {
      const wilayaId = wilayaOf(rate);
      return wilayaId === null ? [] : [{ rate, wilayaId }];
    });
    const outcomes = await resolved.reduce<Promise<('saved' | 'keptManual')[]>>(async (previous, { rate, wilayaId }) => {
      const done = await previous;
      const scope = { providerId: connection.providerId, accountId: connection.id, wilayaId, deliveryMode: rate.deliveryMode, maxWeightGrams: rate.maxWeightGrams };
      const existing = await tx.shippingRate.findFirst({ where: scope, select: { id: true, source: true } });
      if (existing && existing.source !== 'api_sync') return [...done, 'keptManual'];
      const data = {
        carrierCost: rate.carrierCost,
        customerFee: rate.carrierCost,
        returnCost: rate.returnCost,
        source: 'api_sync',
        syncedAt: now,
        staleAfter: new Date(now.getTime() + rateMaxAgeHours * MS_PER_HOUR),
        syncRunId: runId,
        isActive: true,
      };
      if (existing) await tx.shippingRate.update({ where: { id: existing.id }, data });
      else await tx.shippingRate.create({ data: { ...scope, ...data } });
      return [...done, 'saved'];
    }, Promise.resolve([]));
    const deactivated = await tx.shippingRate.updateMany({
      where: { accountId: connection.id, source: 'api_sync', isActive: true, OR: [{ syncRunId: { not: runId } }, { syncRunId: null }] },
      data: { isActive: false },
    });
    return {
      saved: outcomes.filter((outcome) => outcome === 'saved').length,
      keptManual: outcomes.filter((outcome) => outcome === 'keptManual').length,
      unresolved: rates.length - resolved.length,
      deactivated: deactivated.count,
    };
  }

  /** Official wilaya code when it exists, else the connection's confirmed wilaya-level mapping of the provider's code. */
  private async wilayaResolver(tx: Tx, connectionId: string): Promise<(rate: ProviderRate) => number | null> {
    const [wilayas, mappings] = await Promise.all([
      tx.wilaya.findMany({ select: { id: true } }),
      tx.providerLocationMapping.findMany({ where: { accountId: connectionId, communeId: null, status: 'confirmed', wilayaId: { not: null } }, select: { externalCode: true, wilayaId: true } }),
    ]);
    const known = new Set(wilayas.map((wilaya) => wilaya.id));
    const mapped = new Map(mappings.map((mapping) => [mapping.externalCode, mapping.wilayaId]));
    return (rate) => (rate.officialWilayaCode !== null && known.has(rate.officialWilayaCode) ? rate.officialWilayaCode : (mapped.get(rate.externalWilayaCode) ?? null));
  }

  private async runSchedule(): Promise<void> {
    try {
      const started = await this.scheduleDue(new Date());
      if (started) this.logger.log(`Started ${started} scheduled rate synchronisation(s)`);
    } catch (error: unknown) {
      this.logger.error('Rate sync schedule failed', error instanceof Error ? error.stack : String(error));
    }
  }
}
