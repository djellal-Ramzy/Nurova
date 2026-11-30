import { createHash, randomBytes } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  ConnectionMode,
  ConnectionStatus,
  DeliveryMode,
  PermissionKey,
  ShippingConnectionView,
  ShippingProviderItem,
  ShippingWebhookUrl,
} from '@nuvora/contracts';
import type { Prisma } from '@nuvora/database';
import { PrismaService } from '../../../database/prisma.service.js';
import { AuditService } from '../../audit/audit.service.js';
import { IntegrationCredentialService } from '../../integrations/integration-credential.service.js';
import type { CredentialField, ShippingProviderAdapter } from '../core/provider-adapter.js';
import { ProviderRegistry } from '../core/provider-registry.js';
import { ConnectionContextFactory, type ConnectionRow } from './connection-context.factory.js';

/** The staff member acting, from the request. */
export type ConnectionActor = { id: string; permissions: ReadonlySet<PermissionKey>; ipAddress: string | null };

export type CreateConnectionInput = {
  providerId: string;
  label: string;
  connectionMode: ConnectionMode;
  enabledModes?: DeliveryMode[];
  fromWilayaId?: number | null;
  credentials?: Record<string, unknown>;
};

/** 256 bits: the URL token is the only thing protecting an unsigned webhook. */
const WEBHOOK_TOKEN_BYTES = 32;

export type UpdateConnectionInput = { label?: string; enabledModes?: DeliveryMode[]; fromWilayaId?: number | null; enabled?: boolean };

const ALL_MODES: readonly DeliveryMode[] = ['home', 'stop_desk'];
const MAX_CREDENTIAL_LENGTH = 500;
const TRANSACTION_TIMEOUT_MS = 10_000;
const UNREACHABLE = 'Could not reach the provider';

const invalid = (fields: Record<string, string>, message = 'Some values are invalid'): BadRequestException =>
  new BadRequestException({ message, code: 'invalid_connection', fields });
const conflict = (message: string, code: string): ConflictException => new ConflictException({ message, code });

/** What the audit log keeps about a connection: never a credential. */
const auditView = (row: Pick<ConnectionRow, 'label' | 'connectionMode' | 'status' | 'enabledModes' | 'isDefault' | 'fromWilayaId'>): Record<string, unknown> => ({
  label: row.label,
  connectionMode: row.connectionMode,
  status: row.status,
  enabledModes: row.enabledModes,
  isDefault: row.isDefault,
  fromWilayaId: row.fromWilayaId,
});

/** Errors per field for credentials typed against the adapter's form; empty when they fit. */
const fieldProblem = (field: CredentialField, value: unknown): string | null => {
  if (value === undefined || value === '') return field.required ? 'Required' : null;
  if (typeof value !== 'string') return 'Must be text';
  return value.length > MAX_CREDENTIAL_LENGTH ? 'Too long' : null;
};

const credentialProblems = (fields: readonly CredentialField[], values: Record<string, unknown>): Record<string, string> => {
  const known = new Set(fields.map((field) => field.key));
  const unknown: [string, string][] = Object.keys(values)
    .filter((key) => !known.has(key))
    .map((key) => [key, 'Unknown field']);
  const checked: [string, string][] = fields.flatMap((field): [string, string][] => {
    const problem = fieldProblem(field, values[field.key]);
    return problem ? [[field.key, problem]] : [];
  });
  return Object.fromEntries([...unknown, ...checked]);
};

/**
 * Settings → Shipping Providers: the owner's connections. Manual
 * connections need shipping.manage; anything that touches credentials (an
 * API connection, rotating, disconnecting it) also needs
 * integrations.manage. Credentials are write-only: encrypted on the way in,
 * shown masked to integration managers only, never logged or audited.
 * Connections are never deleted.
 */
@Injectable()
export class ShippingConnectionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: ProviderRegistry,
    private readonly credentials: IntegrationCredentialService,
    private readonly contexts: ConnectionContextFactory,
    private readonly audit: AuditService,
  ) {}

  async providers(): Promise<ShippingProviderItem[]> {
    const rows = await this.prisma.deliveryProvider.findMany({ where: { isSupported: true }, orderBy: [{ name: 'asc' }] });
    return rows.map((row) => {
      const adapter = this.registry.adapterFor({ connectionMode: 'api', provider: row });
      const capabilities = adapter?.getCapabilities() ?? null;
      return {
        id: row.id,
        code: row.code,
        name: row.name,
        integrationMode: row.integrationMode as ShippingProviderItem['integrationMode'],
        catalogueStatus: row.catalogueStatus as ShippingProviderItem['catalogueStatus'],
        website: row.website,
        connectionModes: adapter ? ['manual', 'api'] : ['manual'],
        credentialFields: adapter ? adapter.definition.credentialFields.map((field) => ({ ...field })) : [],
        operations: capabilities ? { ...capabilities.operations } : null,
        apiDeliveryModes: capabilities ? [...capabilities.deliveryModes] : null,
      };
    });
  }

  async list(actor: ConnectionActor): Promise<ShippingConnectionView[]> {
    const rows = await this.prisma.deliveryProviderAccount.findMany({ include: { provider: true }, orderBy: { createdAt: 'asc' } });
    return Promise.all(rows.map((row) => this.view(row, actor)));
  }

  async get(id: string, actor: ConnectionActor): Promise<ShippingConnectionView> {
    return this.view(await this.contexts.load(id), actor);
  }

  async create(input: CreateConnectionInput, actor: ConnectionActor): Promise<ShippingConnectionView> {
    const provider = await this.prisma.deliveryProvider.findFirst({ where: { id: input.providerId, isSupported: true } });
    if (!provider) throw new NotFoundException({ message: 'Shipping provider not found', code: 'provider_not_found' });
    await this.checkWilaya(input.fromWilayaId);
    const adapter = input.connectionMode === 'api' ? this.apiAdapterFor(provider, actor) : null;
    const secrets = this.checkCredentials(adapter, input.credentials);
    const enabledModes = this.checkModes(adapter, input.enabledModes ?? [...(adapter?.getCapabilities().deliveryModes ?? ALL_MODES)]);

    const created = await this.prisma.$transaction(
      async (tx) => {
        const credential = adapter ? await this.credentials.save({ provider: provider.code, label: input.label, secrets }, tx) : null;
        const row = await tx.deliveryProviderAccount.create({
          data: { providerId: provider.id, label: input.label, connectionMode: input.connectionMode, credentialId: credential?.id ?? null, enabledModes, fromWilayaId: input.fromWilayaId ?? null },
          include: { provider: true },
        });
        await this.record(tx, actor, 'shipping.connection_created', row.id, undefined, { provider: provider.code, ...auditView(row) });
        return row;
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
    return this.view(created, actor);
  }

  async update(id: string, input: UpdateConnectionInput, actor: ConnectionActor): Promise<ShippingConnectionView> {
    const current = await this.contexts.load(id);
    if (current.status === 'disconnected') throw conflict('A disconnected connection cannot be changed', 'connection_disconnected');
    await this.checkWilaya(input.fromWilayaId);
    const adapter = current.connectionMode === 'api' ? this.registry.adapterFor({ connectionMode: 'api', provider: current.provider }) : null;
    const enabledModes = input.enabledModes ? this.checkModes(adapter, input.enabledModes) : undefined;
    const status = this.statusAfterToggle(current.status as ConnectionStatus, input.enabled);
    const data: Prisma.DeliveryProviderAccountUpdateInput = {
      ...(input.label !== undefined ? { label: input.label } : {}),
      ...(enabledModes ? { enabledModes } : {}),
      ...(input.fromWilayaId !== undefined ? { fromWilayaId: input.fromWilayaId } : {}),
      ...(status !== current.status ? { status, isActive: status !== 'disabled', ...(status === 'disabled' ? { isDefault: false } : {}) } : {}),
    };
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.deliveryProviderAccount.update({ where: { id }, data, include: { provider: true } });
      await this.record(tx, actor, 'shipping.connection_updated', id, auditView(current), auditView(row));
      return row;
    });
    return this.view(updated, actor);
  }

  /** Asks the provider whether the connection works; the outcome is stored on the connection. */
  async test(id: string, actor: ConnectionActor): Promise<ShippingConnectionView> {
    const { connection, adapter, context } = await this.contexts.forCall(id);
    const outcome = await adapter.testConnection(context).catch(() => ({ ok: false as const, error: { kind: 'temporary' as const, message: UNREACHABLE } }));
    const data: Prisma.DeliveryProviderAccountUpdateInput = outcome.ok
      ? { status: 'connected', lastError: null, lastTestedAt: new Date(), ...(outcome.value.capabilities ? { capabilitiesSnapshot: outcome.value.capabilities as Prisma.InputJsonValue } : {}) }
      : { status: 'failing', lastError: outcome.error.message, lastTestedAt: new Date() };
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.deliveryProviderAccount.update({ where: { id }, data, include: { provider: true } });
      await this.record(tx, actor, 'shipping.connection_tested', id, { status: connection.status }, { status: row.status, error: row.lastError });
      return row;
    });
    return this.view(updated, actor);
  }

  async rotateCredentials(id: string, values: Record<string, unknown>, actor: ConnectionActor): Promise<ShippingConnectionView> {
    this.requireIntegrations(actor);
    const current = await this.contexts.load(id);
    if (current.connectionMode !== 'api' || !current.credentialId) throw conflict('Only API connections have credentials', 'not_an_api_connection');
    if (current.status === 'disconnected') throw conflict('A disconnected connection cannot be changed', 'connection_disconnected');
    const adapter = this.registry.adapterFor({ connectionMode: 'api', provider: current.provider });
    if (!adapter) throw conflict('This provider has no API integration (any more)', 'no_api_adapter');
    const secrets = this.checkCredentials(adapter, values);
    const credentialId = current.credentialId;
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.credentials.rotate(credentialId, secrets, tx);
      const row = await tx.deliveryProviderAccount.update({
        where: { id },
        data: { ...(current.status === 'disabled' ? {} : { status: 'untested' }), lastError: null },
        include: { provider: true },
      });
      await this.record(tx, actor, 'shipping.credentials_rotated', id, { status: current.status }, { status: row.status });
      return row;
    });
    return this.view(updated, actor);
  }

  async setDefault(id: string, actor: ConnectionActor): Promise<ShippingConnectionView> {
    const current = await this.contexts.load(id);
    if (current.status === 'disabled' || current.status === 'disconnected') throw conflict(`A ${current.status} connection cannot be the default`, 'connection_unavailable');
    const updated = await this.prisma.$transaction(async (tx) => {
      const previous = await tx.deliveryProviderAccount.findFirst({ where: { isDefault: true, NOT: { id } }, select: { id: true } });
      await tx.deliveryProviderAccount.updateMany({ where: { isDefault: true, NOT: { id } }, data: { isDefault: false } });
      const row = await tx.deliveryProviderAccount.update({ where: { id }, data: { isDefault: true }, include: { provider: true } });
      await this.record(tx, actor, 'shipping.default_changed', id, { defaultConnectionId: previous?.id ?? null }, { defaultConnectionId: id });
      return row;
    });
    return this.view(updated, actor);
  }

  /** Destroys the credential and stops every use; the row, its shipments and history stay. */
  async disconnect(id: string, actor: ConnectionActor): Promise<ShippingConnectionView> {
    const current = await this.contexts.load(id);
    if (current.connectionMode === 'api') this.requireIntegrations(actor);
    if (current.status === 'disconnected') throw conflict('This connection is already disconnected', 'connection_disconnected');
    const credentialId = current.credentialId;
    const updated = await this.prisma.$transaction(async (tx) => {
      if (credentialId) await this.credentials.destroy(credentialId, tx);
      const row = await tx.deliveryProviderAccount.update({
        where: { id },
        // The webhook URL token dies with the credential.
        data: { status: 'disconnected', disconnectedAt: new Date(), isDefault: false, isActive: false, webhookTokenHash: null },
        include: { provider: true },
      });
      await this.record(tx, actor, 'shipping.connection_disconnected', id, auditView(current), auditView(row));
      return row;
    });
    return this.view(updated, actor);
  }

  /**
   * A new secret webhook URL for a provider that signs nothing (spec §8.9):
   * shown once, only its hash kept; the previous URL stops working.
   */
  async issueWebhookToken(id: string, actor: ConnectionActor): Promise<ShippingWebhookUrl> {
    this.requireIntegrations(actor);
    const current = await this.contexts.load(id);
    if (current.connectionMode !== 'api' || current.status === 'disconnected') throw conflict('Only a connected API connection receives webhooks', 'connection_unavailable');
    const token = randomBytes(WEBHOOK_TOKEN_BYTES).toString('base64url');
    await this.prisma.$transaction(async (tx) => {
      await tx.deliveryProviderAccount.update({ where: { id }, data: { webhookTokenHash: createHash('sha256').update(token).digest('hex') } });
      await this.record(tx, actor, 'shipping.webhook_token_issued', id, undefined, { rotated: current.webhookTokenHash !== null });
    });
    return { path: `/api/webhooks/shipping/${id}/${token}` };
  }

  private apiAdapterFor(provider: ConnectionRow['provider'], actor: ConnectionActor): ShippingProviderAdapter {
    this.requireIntegrations(actor);
    const adapter = this.registry.adapterFor({ connectionMode: 'api', provider });
    if (!adapter) throw conflict('This provider can only be connected manually for now', 'no_api_adapter');
    return adapter;
  }

  private checkCredentials(adapter: ShippingProviderAdapter | null, values: Record<string, unknown> | undefined): Record<string, string> {
    if (!adapter) {
      if (values && Object.keys(values).length > 0) throw invalid({ credentials: 'Manual connections have no credentials' });
      return {};
    }
    const provided = values ?? {};
    const problems = credentialProblems(adapter.definition.credentialFields, provided);
    if (Object.keys(problems).length > 0) throw invalid(problems, 'Some credentials are missing or invalid');
    return Object.fromEntries(Object.entries(provided).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== ''));
  }

  private checkModes(adapter: ShippingProviderAdapter | null, modes: readonly DeliveryMode[]): DeliveryMode[] {
    const supported = adapter?.getCapabilities().deliveryModes ?? ALL_MODES;
    const unsupported = modes.filter((mode) => !supported.includes(mode));
    if (modes.length === 0 || unsupported.length > 0) throw invalid({ enabledModes: `Choose among: ${supported.join(', ')}` });
    return [...modes];
  }

  private async checkWilaya(wilayaId: number | null | undefined): Promise<void> {
    if (wilayaId === undefined || wilayaId === null) return;
    if (!(await this.prisma.wilaya.findUnique({ where: { id: wilayaId }, select: { id: true } }))) throw invalid({ fromWilayaId: 'Unknown wilaya' });
  }

  /** Re-enabling returns to "untested": the connection must prove it works again. */
  private statusAfterToggle(status: ConnectionStatus, enabled: boolean | undefined): ConnectionStatus {
    if (enabled === false) return 'disabled';
    if (enabled === true && status === 'disabled') return 'untested';
    return status;
  }

  private requireIntegrations(actor: ConnectionActor): void {
    if (!actor.permissions.has('integrations.manage')) throw new ForbiddenException({ message: 'Managing provider credentials needs the integrations permission', code: 'missing_permission' });
  }

  private async view(row: ConnectionRow, actor: ConnectionActor): Promise<ShippingConnectionView> {
    const showCredentials = row.connectionMode === 'api' && row.credentialId !== null && row.status !== 'disconnected' && actor.permissions.has('integrations.manage');
    return {
      id: row.id,
      provider: { id: row.provider.id, code: row.provider.code, name: row.provider.name },
      label: row.label,
      connectionMode: row.connectionMode as ConnectionMode,
      status: row.status as ConnectionStatus,
      enabledModes: row.enabledModes as DeliveryMode[],
      isDefault: row.isDefault,
      fromWilayaId: row.fromWilayaId,
      lastTestedAt: row.lastTestedAt?.toISOString() ?? null,
      lastError: row.lastError,
      disconnectedAt: row.disconnectedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      maskedCredentials: showCredentials && row.credentialId ? await this.credentials.masked(row.credentialId) : null,
    };
  }

  private async record(
    tx: Prisma.TransactionClient,
    actor: ConnectionActor,
    action: 'shipping.connection_created' | 'shipping.connection_updated' | 'shipping.connection_tested' | 'shipping.credentials_rotated' | 'shipping.default_changed' | 'shipping.connection_disconnected' | 'shipping.webhook_token_issued',
    connectionId: string,
    before: Record<string, unknown> | undefined,
    after: Record<string, unknown>,
  ): Promise<void> {
    await this.audit.record({ actorId: actor.id, ipAddress: actor.ipAddress, action, entityType: 'shipping_connection', entityId: connectionId, before, after }, tx);
  }
}
