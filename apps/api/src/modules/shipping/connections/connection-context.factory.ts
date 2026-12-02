import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@nuvora/database';
import { PrismaService } from '../../../database/prisma.service.js';
import { IntegrationCredentialService } from '../../integrations/integration-credential.service.js';
import type { ProviderContext, ShippingProviderAdapter } from '../core/provider-adapter.js';
import { ProviderHttpClientFactory } from '../core/provider-http-client.js';
import { ProviderRegistry } from '../core/provider-registry.js';

const CONNECTION_INCLUDE = { provider: true } satisfies Prisma.DeliveryProviderAccountInclude;
export type ConnectionRow = Prisma.DeliveryProviderAccountGetPayload<{ include: typeof CONNECTION_INCLUDE }>;

export type ConnectionCall = { connection: ConnectionRow; adapter: ShippingProviderAdapter; context: ProviderContext };

/** Statuses in which no provider call is made. */
const UNUSABLE_STATUSES: ReadonlySet<string> = new Set(['disabled', 'disconnected']);

/**
 * Everything one provider call needs for a connection: its adapter, its
 * credentials decrypted for this call only, an HTTP client scoped to it
 * (rate limit, logs). The only place credentials are revealed for shipping.
 */
@Injectable()
export class ConnectionContextFactory {
  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: ProviderRegistry,
    private readonly credentials: IntegrationCredentialService,
    private readonly http: ProviderHttpClientFactory,
  ) {}

  async load(connectionId: string): Promise<ConnectionRow> {
    const connection = await this.prisma.deliveryProviderAccount.findUnique({ where: { id: connectionId }, include: CONNECTION_INCLUDE });
    if (!connection) throw new NotFoundException({ message: 'Shipping connection not found', code: 'connection_not_found' });
    return connection;
  }

  /** Throws 409 when the connection cannot be used (disabled, disconnected, no adapter). */
  async forCall(connectionId: string): Promise<ConnectionCall> {
    const connection = await this.load(connectionId);
    if (UNUSABLE_STATUSES.has(connection.status)) {
      throw new ConflictException({ message: `This connection is ${connection.status}`, code: 'connection_unavailable' });
    }
    const adapter = this.registry.adapterFor({ connectionMode: connection.connectionMode, provider: connection.provider });
    if (!adapter) throw new ConflictException({ message: 'This provider has no API integration (any more)', code: 'no_api_adapter' });
    const secrets = connection.connectionMode === 'api' && connection.credentialId ? await this.credentials.reveal(connection.credentialId) : {};
    const context: ProviderContext = {
      connectionId: connection.id,
      credentials: secrets,
      settings: (connection.settings ?? {}) as Record<string, unknown>,
      baseUrl: connection.provider.baseUrl,
      http: this.http.forConnection({ provider: connection.provider.code, connectionId: connection.id, requestsPerMinute: adapter.getCapabilities().limits.requestsPerMinute }),
      now: () => new Date(),
    };
    return { connection, adapter, context };
  }
}
