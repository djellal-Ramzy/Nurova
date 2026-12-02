import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { CatalogueStatus } from '@nuvora/contracts';
import { PrismaService } from '../../database/prisma.service.js';
import { PROVIDER_CATALOGUE, type CatalogueEntry } from './catalogue.js';
import { ProviderRegistry } from './core/provider-registry.js';

const SYNC_LOCK = 'nuvora:shipping:catalogue';

export type CatalogueSyncResult = { upserted: number; unsupported: number };

/**
 * Mirrors the code catalogue into delivery_providers at start-up (rows are
 * needed for connections, shipments and history). Never deletes: a provider
 * that left the catalogue keeps its row with is_supported = false, so its
 * shipments and connections stay readable.
 */
@Injectable()
export class CatalogueSyncService implements OnApplicationBootstrap {
  private readonly logger = new Logger(CatalogueSyncService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: ProviderRegistry,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const result = await this.sync();
    if (result.unsupported) this.logger.warn(`${result.unsupported} provider(s) no longer in the catalogue: kept, marked unsupported`);
  }

  async sync(entries: readonly CatalogueEntry[] = PROVIDER_CATALOGUE): Promise<CatalogueSyncResult> {
    return this.prisma.$transaction(async (tx) => {
      // Every instance starts this at boot: one at a time.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${SYNC_LOCK}))`;
      await Promise.all(
        entries.map((entry) => {
          const data = {
            name: entry.name,
            apiFamily: entry.apiFamily,
            baseUrl: entry.baseUrl,
            integrationMode: entry.integrationMode,
            catalogueStatus: this.statusOf(entry),
            website: entry.website,
            isSupported: true,
          };
          return tx.deliveryProvider.upsert({ where: { code: entry.code }, create: { code: entry.code, ...data }, update: data });
        }),
      );
      const retired = await tx.deliveryProvider.updateMany({
        where: { code: { notIn: entries.map((entry) => entry.code) }, isSupported: true },
        data: { isSupported: false },
      });
      return { upserted: entries.length, unsupported: retired.count };
    });
  }

  /** "adapter_available" is a fact of the running code, not of the catalogue text. */
  private statusOf(entry: CatalogueEntry): CatalogueStatus {
    return this.registry.hasApiAdapter(entry.apiFamily) ? 'adapter_available' : entry.catalogueStatus;
  }
}
