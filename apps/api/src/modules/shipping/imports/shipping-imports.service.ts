import { ConflictException, Injectable } from '@nestjs/common';
import type { DeliveryMode, ShippingImportKind, ShippingImportRequest, ShippingImportResult } from '@nuvora/contracts';
import type { Prisma } from '@nuvora/database';
import { PrismaService } from '../../../database/prisma.service.js';
import { AuditService, type AuditActor } from '../../audit/audit.service.js';
import { ConnectionContextFactory, type ConnectionRow } from '../connections/connection-context.factory.js';
import { parseCsv } from './csv.js';
import { validateCoverage, validateRates, type CoverageRow, type ImportError, type ImportReference, type RateRow, type Validated } from './import-templates.js';

type Tx = Prisma.TransactionClient;
type Counts = { saved: number; keptOther: number; deactivated: number };

const MAX_REPORTED_ERRORS = 200;
const APPLY_TIMEOUT_MS = 60_000;
const FILE_SOURCE = 'provider_file';
const RUN_KIND: Readonly<Record<ShippingImportKind, 'locations' | 'rates'>> = { coverage: 'locations', rates: 'rates' };

const result = (request: ShippingImportRequest, rowCount: number, errors: readonly ImportError[], applied?: { counts: Counts; runId: string }): ShippingImportResult => ({
  kind: request.kind,
  dryRun: request.dryRun,
  applied: applied !== undefined,
  rowCount,
  errors: errors.slice(0, MAX_REPORTED_ERRORS),
  counts: applied?.counts ?? null,
  runId: applied?.runId ?? null,
});

const tally = (outcomes: readonly ('saved' | 'kept')[], deactivated: number): Counts => ({
  saved: outcomes.filter((outcome) => outcome === 'saved').length,
  keptOther: outcomes.filter((outcome) => outcome === 'kept').length,
  deactivated,
});

/** Runs one async step per item, in order (rows share a transaction connection). */
const sequentially = async <T, R>(items: readonly T[], step: (item: T) => Promise<R>): Promise<R[]> =>
  items.reduce<Promise<R[]>>(async (previous, item) => [...(await previous), await step(item)], Promise.resolve([]));

/**
 * Coverage and rates from a CSV file in NUVORA's template (spec §8.6),
 * for any provider — typically one without an API, from the official file
 * it supplies. Every line is checked first; a dry run stops there. A real
 * import saves only a fully valid file, in one transaction, as
 * `provider_file` data: it replaces that connection's previous file rows
 * (missing ones switched off), never touches what staff typed or what the
 * provider's API supplied, and is recorded as a sync run with its file name.
 */
@Injectable()
export class ShippingImportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly contexts: ConnectionContextFactory,
    private readonly audit: AuditService,
  ) {}

  async import(connectionId: string, request: ShippingImportRequest, actor: AuditActor & { actorId: string }): Promise<ShippingImportResult> {
    const connection = await this.contexts.load(connectionId);
    if (connection.status === 'disconnected') throw new ConflictException({ message: 'A disconnected connection cannot be changed', code: 'connection_disconnected' });
    const parsed = parseCsv(request.content);
    if (!parsed.ok) return result(request, 0, [{ line: 1, field: null, message: parsed.error }]);
    const reference = await this.reference(connection);
    const validated: Validated<CoverageRow | RateRow> = request.kind === 'coverage' ? validateCoverage(parsed.table, reference) : validateRates(parsed.table, reference);
    const rowCount = parsed.table.rows.length;
    if (request.dryRun || validated.errors.length > 0) return result(request, rowCount, validated.errors);

    const applied = await this.prisma.$transaction(
      async (tx) => {
        const run = await tx.shippingSyncRun.create({ data: { accountId: connectionId, kind: RUN_KIND[request.kind], trigger: 'file_import', fileName: request.fileName }, select: { id: true } });
        const counts =
          request.kind === 'coverage'
            ? await this.applyCoverage(tx, connection, run.id, validated.rows as CoverageRow[], actor.actorId)
            : await this.applyRates(tx, connection, run.id, validated.rows as RateRow[]);
        await tx.shippingSyncRun.update({ where: { id: run.id }, data: { status: 'succeeded', finishedAt: new Date(), counts: { ...counts, rows: rowCount } } });
        await this.audit.record(
          { ...actor, action: 'shipping.file_imported', entityType: 'shipping_connection', entityId: connectionId, after: { kind: request.kind, fileName: request.fileName, rows: rowCount, ...counts } },
          tx,
        );
        return { counts, runId: String(run.id) };
      },
      { timeout: APPLY_TIMEOUT_MS },
    );
    return result(request, rowCount, [], applied);
  }

  private async reference(connection: ConnectionRow): Promise<ImportReference> {
    const [wilayas, communes] = await Promise.all([this.prisma.wilaya.findMany({ select: { id: true } }), this.prisma.commune.findMany({ select: { id: true, wilayaId: true } })]);
    return {
      wilayaIds: new Set(wilayas.map((wilaya) => wilaya.id)),
      communeWilaya: new Map(communes.map((commune) => [commune.id, commune.wilayaId])),
      enabledModes: connection.enabledModes as DeliveryMode[],
    };
  }

  private async applyCoverage(tx: Tx, connection: ConnectionRow, runId: bigint, rows: readonly CoverageRow[], staffId: string): Promise<Counts> {
    const outcomes = await sequentially(rows, async (row): Promise<'saved' | 'kept'> => {
      const scope = { providerId: connection.providerId, accountId: connection.id, wilayaId: row.wilayaId, communeId: row.communeId };
      const existing = await tx.providerLocationMapping.findFirst({ where: scope, select: { id: true, source: true } });
      if (existing && existing.source !== FILE_SOURCE) return 'kept';
      const data = {
        externalCode: String(row.communeId ?? row.wilayaId),
        status: 'confirmed',
        matchMethod: 'manual',
        source: FILE_SOURCE,
        isDeliverable: true,
        supportsHome: row.supportsHome,
        supportsStopDesk: row.supportsStopDesk,
        confirmedById: staffId,
        syncRunId: runId,
        syncedAt: new Date(),
      };
      if (existing) await tx.providerLocationMapping.update({ where: { id: existing.id }, data });
      else await tx.providerLocationMapping.create({ data: { ...scope, ...data } });
      return 'saved';
    });
    const deactivated = await tx.providerLocationMapping.updateMany({
      where: { accountId: connection.id, source: FILE_SOURCE, isDeliverable: true, OR: [{ syncRunId: { not: runId } }, { syncRunId: null }] },
      data: { isDeliverable: false },
    });
    return tally(outcomes, deactivated.count);
  }

  private async applyRates(tx: Tx, connection: ConnectionRow, runId: bigint, rows: readonly RateRow[]): Promise<Counts> {
    const outcomes = await sequentially(rows, async (row): Promise<'saved' | 'kept'> => {
      const scope = { providerId: connection.providerId, accountId: connection.id, wilayaId: row.wilayaId, deliveryMode: row.deliveryMode, maxWeightGrams: row.maxWeightGrams };
      const existing = await tx.shippingRate.findFirst({ where: scope, select: { id: true, source: true } });
      if (existing && existing.source !== FILE_SOURCE) return 'kept';
      // File rates do not expire by age (no stale_after): the import date is shown, the next import replaces them.
      const data = { customerFee: row.customerFee, carrierCost: row.carrierCost, returnCost: row.returnCost, source: FILE_SOURCE, syncedAt: new Date(), staleAfter: null, syncRunId: runId, isActive: true };
      if (existing) await tx.shippingRate.update({ where: { id: existing.id }, data });
      else await tx.shippingRate.create({ data: { ...scope, ...data } });
      return 'saved';
    });
    const deactivated = await tx.shippingRate.updateMany({
      where: { accountId: connection.id, source: FILE_SOURCE, isActive: true, OR: [{ syncRunId: { not: runId } }, { syncRunId: null }] },
      data: { isActive: false },
    });
    return tally(outcomes, deactivated.count);
  }
}
