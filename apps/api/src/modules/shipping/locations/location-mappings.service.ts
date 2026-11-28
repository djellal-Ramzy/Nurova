import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  SYNC_RUN_KINDS,
  type MappingMatchMethod,
  type MappingStatus,
  type ShippingDataSource,
  type ShippingMappingsPage,
  type ShippingMappingView,
  type SyncRunKind,
  type SyncRunsResponse,
  type SyncRunView,
} from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { PrismaService } from '../../../database/prisma.service.js';
import { AuditService, type AuditActor } from '../../audit/audit.service.js';
import { ConnectionContextFactory } from '../connections/connection-context.factory.js';

const PAGE_SIZE = 100;
const RECENT_RUNS = 50;
const UNIQUE_VIOLATION = 'P2002';

const MAPPING_INCLUDE = { wilaya: { select: { id: true, nameFr: true, nameAr: true } }, commune: { select: { id: true, nameFr: true, nameAr: true } } } satisfies Prisma.ProviderLocationMappingInclude;
type MappingRow = Prisma.ProviderLocationMappingGetPayload<{ include: typeof MAPPING_INCLUDE }>;

export type MappingFilter = { status?: MappingStatus; wilayaId?: number; page?: number };
export type MappingDecision = { status: 'confirmed' | 'rejected'; wilayaId?: number; communeId?: number | null };
export type ManualCoverage = { wilayaId: number; communeId?: number | null; supportsHome?: boolean; supportsStopDesk?: boolean };

const toView = (row: MappingRow): ShippingMappingView => ({
  id: row.id,
  wilaya: row.wilaya,
  commune: row.commune,
  externalCode: row.externalCode,
  externalName: row.externalName,
  status: row.status as MappingStatus,
  matchMethod: row.matchMethod as MappingMatchMethod,
  source: row.source as ShippingDataSource,
  isDeliverable: row.isDeliverable,
  supportsHome: row.supportsHome,
  supportsStopDesk: row.supportsStopDesk,
  syncedAt: row.syncedAt.toISOString(),
});

const toRunView = (row: Prisma.ShippingSyncRunGetPayload<object>): SyncRunView => ({
  id: String(row.id),
  kind: row.kind as SyncRunKind,
  trigger: row.trigger as SyncRunView['trigger'],
  status: row.status as SyncRunView['status'],
  fileName: row.fileName,
  counts: (row.counts as Record<string, unknown> | null) ?? null,
  error: row.error,
  startedAt: row.startedAt.toISOString(),
  finishedAt: row.finishedAt?.toISOString() ?? null,
});

const alreadyMapped = (): ConflictException => new ConflictException({ message: 'This connection already has an entry for that place', code: 'mapping_exists' });

/**
 * Staff side of locations: review what a sync found (confirm, reject,
 * correct), enter coverage by hand, read synchronisation history. A
 * person's decision is remembered (confirmed_by_id) and outlives syncs.
 */
@Injectable()
export class LocationMappingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly contexts: ConnectionContextFactory,
    private readonly audit: AuditService,
  ) {}

  async list(connectionId: string, filter: MappingFilter): Promise<ShippingMappingsPage> {
    await this.contexts.load(connectionId);
    const page = filter.page ?? 1;
    const where = { accountId: connectionId, ...(filter.status ? { status: filter.status } : {}), ...(filter.wilayaId ? { wilayaId: filter.wilayaId } : {}) } satisfies Prisma.ProviderLocationMappingWhereInput;
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.providerLocationMapping.findMany({ where, include: MAPPING_INCLUDE, orderBy: [{ wilayaId: 'asc' }, { communeId: 'asc' }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
      this.prisma.providerLocationMapping.count({ where }),
    ]);
    return { items: rows.map(toView), total, page, pageSize: PAGE_SIZE };
  }

  async decide(mappingId: string, decision: MappingDecision, actor: AuditActor & { actorId: string }): Promise<ShippingMappingView> {
    const current = await this.prisma.providerLocationMapping.findUnique({ where: { id: mappingId }, include: MAPPING_INCLUDE });
    if (!current) throw new NotFoundException({ message: 'Mapping not found', code: 'mapping_not_found' });
    const corrected = decision.wilayaId !== undefined || decision.communeId !== undefined;
    const target = corrected ? await this.place(decision.wilayaId ?? current.wilayaId, decision.communeId === undefined ? current.communeId : decision.communeId) : null;
    const data = {
      status: decision.status,
      confirmedById: actor.actorId,
      ...(target ? { wilayaId: target.wilayaId, communeId: target.communeId, matchMethod: 'manual' } : {}),
    };
    const updated = await this.saving(() =>
      this.prisma.$transaction(async (tx) => {
        const row = await tx.providerLocationMapping.update({ where: { id: mappingId }, data, include: MAPPING_INCLUDE });
        await this.audit.record(
          {
            ...actor,
            action: 'shipping.mapping_changed',
            entityType: 'shipping_connection',
            entityId: current.accountId ?? current.providerId,
            before: { mappingId, status: current.status, wilayaId: current.wilayaId, communeId: current.communeId },
            after: { mappingId, status: row.status, wilayaId: row.wilayaId, communeId: row.communeId },
          },
          tx,
        );
        return row;
      }),
    );
    return toView(updated);
  }

  async addCoverage(connectionId: string, coverage: ManualCoverage, actor: AuditActor & { actorId: string }): Promise<ShippingMappingView> {
    const connection = await this.contexts.load(connectionId);
    if (connection.status === 'disconnected') throw new ConflictException({ message: 'A disconnected connection cannot be changed', code: 'connection_disconnected' });
    const target = await this.place(coverage.wilayaId, coverage.communeId ?? null);
    const created = await this.saving(() =>
      this.prisma.$transaction(async (tx) => {
        const row = await tx.providerLocationMapping.create({
          data: {
            providerId: connection.providerId,
            accountId: connectionId,
            wilayaId: target.wilayaId,
            communeId: target.communeId,
            externalCode: String(target.communeId ?? target.wilayaId),
            status: 'confirmed',
            matchMethod: 'manual',
            source: 'manual',
            isDeliverable: true,
            supportsHome: coverage.supportsHome ?? true,
            supportsStopDesk: coverage.supportsStopDesk ?? true,
            confirmedById: actor.actorId,
          },
          include: MAPPING_INCLUDE,
        });
        await this.audit.record(
          { ...actor, action: 'shipping.mapping_changed', entityType: 'shipping_connection', entityId: connectionId, after: { mappingId: row.id, source: 'manual', wilayaId: row.wilayaId, communeId: row.communeId } },
          tx,
        );
        return row;
      }),
    );
    return toView(created);
  }

  async syncRuns(connectionId: string): Promise<SyncRunsResponse> {
    await this.contexts.load(connectionId);
    const runs = await this.prisma.shippingSyncRun.findMany({ where: { accountId: connectionId }, orderBy: { id: 'desc' }, take: RECENT_RUNS });
    const lastSucceeded = await Promise.all(
      SYNC_RUN_KINDS.map(async (kind) => [kind, await this.prisma.shippingSyncRun.findFirst({ where: { accountId: connectionId, kind, status: 'succeeded' }, orderBy: { id: 'desc' } })] as const),
    );
    return {
      lastSucceeded: Object.fromEntries(lastSucceeded.map(([kind, run]) => [kind, run ? toRunView(run) : null])) as SyncRunsResponse['lastSucceeded'],
      runs: runs.map(toRunView),
    };
  }

  /** A wilaya and, optionally, one of its communes. */
  private async place(wilayaId: number | null, communeId: number | null): Promise<{ wilayaId: number; communeId: number | null }> {
    if (wilayaId === null) throw new BadRequestException({ message: 'Choose a wilaya', code: 'invalid_mapping', fields: { wilayaId: 'Required' } });
    const wilaya = await this.prisma.wilaya.findUnique({ where: { id: wilayaId }, select: { id: true } });
    if (!wilaya) throw new BadRequestException({ message: 'Unknown wilaya', code: 'invalid_mapping', fields: { wilayaId: 'Unknown wilaya' } });
    if (communeId === null) return { wilayaId, communeId: null };
    const commune = await this.prisma.commune.findUnique({ where: { id: communeId }, select: { wilayaId: true } });
    if (commune?.wilayaId !== wilayaId) throw new BadRequestException({ message: 'The commune is not in this wilaya', code: 'invalid_mapping', fields: { communeId: 'Not in this wilaya' } });
    return { wilayaId, communeId };
  }

  private async saving<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === UNIQUE_VIOLATION) throw alreadyMapped();
      throw error;
    }
  }
}
