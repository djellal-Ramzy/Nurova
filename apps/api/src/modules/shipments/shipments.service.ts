import { BadGatewayException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { BulkShipmentResult, DeliveryMode, PermissionKey, ReconcileShipmentRequest, ShipmentStatus, ShipmentView } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { AdminAlertsService } from '../notifications/admin-alerts.service.js';
import { OrderTransitionService } from '../orders/order-transition.service.js';
import { ENDED_SHIPMENT_STATUSES } from '../orders/state-machine/shipment-liveness.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { ConnectionContextFactory } from '../shipping/connections/connection-context.factory.js';
import type { CreatedShipment, CreateShipmentRequest, ProviderError, ProviderResult, ShippingLabel, ShippingProviderAdapter } from '../shipping/core/provider-adapter.js';

type Tx = Prisma.TransactionClient;

export const SHIPMENT_CREATE_TOPIC = 'shipment.create';
/** Temporary provider errors are retried by the outbox this many times, then the attempt is given up as failed. */
export const SHIPMENT_CREATE_MAX_ATTEMPTS = 6;

const SHIPPABLE_STATUSES: ReadonlySet<string> = new Set(['confirmed', 'preparing']);
const RETRYABLE: ReadonlySet<ProviderError['kind']> = new Set(['temporary', 'rate_limited']);
const MAX_ERROR_LENGTH = 500;
const GRAMS_PER_UNIT_FALLBACK = 0;
const TRANSACTION_TIMEOUT_MS = 15_000;
const MONEY_DECIMALS = 2;
const UNIQUE_VIOLATION = 'P2002';

/** Staff acting on shipments (from the request). */
export type ShipmentStaff = { id: string; permissions: ReadonlySet<PermissionKey>; ipAddress?: string | null };

/** What the snapshot keeps of a request: everything but the recipient's personal data (rebuilt from the order when sending). */
type RequestSnapshot = Omit<CreateShipmentRequest, 'recipient' | 'note'>;

const SHIPMENT_INCLUDE = { provider: { select: { name: true } }, account: { include: { provider: true } } } satisfies Prisma.ShipmentInclude;
type ShipmentRow = Prisma.ShipmentGetPayload<{ include: typeof SHIPMENT_INCLUDE }>;

const conflict = (code: string, message: string): ConflictException => new ConflictException({ message, code });
const notFound = (): NotFoundException => new NotFoundException({ message: 'Shipment not found', code: 'shipment_not_found' });
const isLive = (status: string): boolean => !(ENDED_SHIPMENT_STATUSES as readonly string[]).includes(status);
const attemptOf = (idempotencyKey: string): number => Number(idempotencyKey.split(':').at(-1)) || 1;
const errorText = (error: ProviderError): string => error.message.slice(0, MAX_ERROR_LENGTH);

/**
 * Shipments at a provider (spec §8.5). `request` writes a pending_creation
 * row and a shipment.create outbox message in one transaction (no stock
 * change); the handler calls the provider outside any transaction, with the
 * attempt's reference as idempotency key. Success → created + T5. A refusal
 * → creation_failed (order and reservations untouched; staff alerted). A
 * temporary error → outbox retry with the same reference. An unknown outcome
 * (timeout) → creation_unknown and no automatic retry: the provider is asked
 * by reference when it documents a lookup, otherwise staff reconcile. A new
 * attempt (n + 1) is possible only once the previous one ended; the partial
 * unique index forbids two live shipments. Cancelling asks the provider
 * first; only its success cancels the shipment (and the order, T7).
 */
@Injectable()
export class ShipmentsService {
  private readonly logger = new Logger(ShipmentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly connections: ConnectionContextFactory,
    private readonly outbox: OutboxService,
    private readonly transitions: OrderTransitionService,
    private readonly audit: AuditService,
    private readonly alerts: AdminAlertsService,
  ) {}

  async request(orderId: string, staff: ShipmentStaff): Promise<ShipmentView> {
    try {
      const shipmentId = await this.prisma.$transaction(async (tx) => this.requestWith(tx, orderId, staff), { timeout: TRANSACTION_TIMEOUT_MS });
      return this.view(shipmentId);
    } catch (error: unknown) {
      // Two requests at once: the partial unique index lets only one live shipment through.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === UNIQUE_VIOLATION) throw conflict('live_shipment', 'This order already has a shipment in progress');
      throw error;
    }
  }

  /** One request per order; each order's outcome is reported, a refusal never stops the others. */
  async requestMany(orderIds: readonly string[], staff: ShipmentStaff): Promise<BulkShipmentResult[]> {
    return orderIds.reduce<Promise<BulkShipmentResult[]>>(async (previous, orderId) => {
      const results = await previous;
      try {
        return [...results, { orderId, ok: true, shipment: await this.request(orderId, staff) }];
      } catch (error: unknown) {
        const body = error instanceof ConflictException || error instanceof NotFoundException ? (error.getResponse() as { code?: string; message?: string }) : null;
        if (!body) throw error;
        return [...results, { orderId, ok: false, code: body.code ?? 'refused', message: body.message ?? 'Refused' }];
      }
    }, Promise.resolve([]));
  }

  async view(shipmentId: string): Promise<ShipmentView> {
    const row = await this.prisma.shipment.findUnique({ where: { id: shipmentId }, include: SHIPMENT_INCLUDE });
    if (!row) throw notFound();
    return this.toView(row);
  }

  /** Outbox handler body: sends the pending attempt. Replays are harmless (only a pending_creation row is sent). */
  async send(shipmentId: string, outboxAttempt: number): Promise<'done' | 'retry'> {
    const shipment = await this.prisma.shipment.findUnique({ where: { id: shipmentId }, include: { ...SHIPMENT_INCLUDE, order: true } });
    if (!shipment || shipment.status !== 'pending_creation' || !shipment.accountId) return 'done';
    const { adapter, context } = await this.connections.forCall(shipment.accountId);
    const snapshot = shipment.requestSnapshot as unknown as RequestSnapshot;
    const request: CreateShipmentRequest = {
      ...snapshot,
      recipient: { fullName: shipment.order.shippingFullName, phoneE164: shipment.order.shippingPhoneE164, phoneAltE164: shipment.order.shippingPhoneAlt },
      note: shipment.order.customerNote,
    };
    const result = await this.call(() => adapter.createShipment(context, request));
    await this.prisma.shipment.update({ where: { id: shipmentId }, data: { attemptCount: { increment: 1 } } });

    if (result.ok) {
      await this.markCreated(shipmentId, result.value);
      return 'done';
    }
    const { error } = result;
    if (RETRYABLE.has(error.kind)) {
      await this.prisma.shipment.update({ where: { id: shipmentId }, data: { lastError: errorText(error) } });
      if (outboxAttempt < SHIPMENT_CREATE_MAX_ATTEMPTS) return 'retry';
      await this.markFailed(shipment, error);
      return 'done';
    }
    if (error.kind === 'unknown_outcome') {
      await this.markUnknown(shipmentId, error);
      // A provider that documents a lookup tells us at once, without creating a duplicate.
      if (adapter.getCapabilities().createShipment?.lookupByReference) await this.lookup(shipmentId, adapter, context, shipment.idempotencyKey);
      return 'done';
    }
    await this.markFailed(shipment, error);
    return 'done';
  }

  /** Staff resolve a creation_unknown: ask the provider, record what they found there, or confirm it was not created. */
  async reconcile(shipmentId: string, request: ReconcileShipmentRequest, staff: ShipmentStaff): Promise<ShipmentView> {
    const shipment = await this.prisma.shipment.findUnique({ where: { id: shipmentId } });
    if (!shipment) throw notFound();
    if (shipment.status !== 'creation_unknown') throw conflict('not_unknown', 'Only a shipment with an unknown outcome can be reconciled');
    if (request.action === 'lookup') {
      if (!shipment.accountId) throw conflict('unsupported', 'This provider cannot look shipments up');
      const { adapter, context } = await this.connections.forCall(shipment.accountId);
      if (!adapter.getCapabilities().createShipment?.lookupByReference) throw conflict('unsupported', 'This provider cannot look shipments up: check its dashboard and record what you find');
      const found = await this.lookup(shipmentId, adapter, context, shipment.idempotencyKey);
      if (found === 'error') throw new BadGatewayException({ message: 'The provider did not answer: try again later', code: 'provider_unavailable' });
    } else if (request.action === 'found') {
      await this.markCreated(shipmentId, { externalId: request.externalId?.trim() || null, trackingNumber: request.trackingNumber.trim(), labelUrl: null, carrierCost: null });
    } else {
      await this.prisma.shipment.updateMany({ where: { id: shipmentId, status: 'creation_unknown' }, data: { status: 'creation_failed', lastError: 'Not created at the provider (checked by staff)' } });
    }
    await this.audit.record({ actorId: staff.id, ipAddress: staff.ipAddress ?? null, action: 'shipment.reconciled', entityType: 'shipment', entityId: shipmentId, after: { action: request.action } });
    return this.view(shipmentId);
  }

  /** The stored link, else the provider's label when it offers labels (409 unsupported otherwise). */
  async label(shipmentId: string): Promise<ShippingLabel> {
    const shipment = await this.prisma.shipment.findUnique({ where: { id: shipmentId } });
    if (!shipment) throw notFound();
    if (shipment.labelUrl) return { kind: 'pdf_url', url: shipment.labelUrl };
    if (!shipment.trackingNumber || !shipment.accountId) throw conflict('no_label', 'This shipment has no label yet');
    const { adapter, context } = await this.connections.forCall(shipment.accountId);
    if (!adapter.getCapabilities().operations.getShippingLabel) throw conflict('unsupported', 'This provider does not offer labels');
    const result = await this.call(() => adapter.getShippingLabel(context, { externalId: shipment.externalId, trackingNumber: shipment.trackingNumber ?? '' }));
    if (!result.ok) throw this.providerFailure(result.error);
    if (result.value.kind === 'pdf_url') await this.prisma.shipment.update({ where: { id: shipmentId }, data: { labelUrl: result.value.url } });
    return result.value;
  }

  /** Provider first; only its success cancels the shipment, then the order (T7, stock released) when it was ready to ship. */
  async cancel(shipmentId: string, input: { reasonCode: string; comment?: string }, staff: ShipmentStaff): Promise<ShipmentView> {
    const shipment = await this.prisma.shipment.findUnique({ where: { id: shipmentId }, include: { account: { include: { provider: true } } } });
    if (!shipment) throw notFound();
    if (!isLive(shipment.status) || shipment.status === 'pending_creation' || shipment.status === 'creation_unknown') {
      throw conflict('not_cancellable', 'Only a shipment registered by the carrier can be cancelled');
    }
    if (shipment.createdVia === 'api') await this.cancelAtProvider(shipment);

    await this.prisma.$transaction(
      async (tx) => {
        const { count } = await tx.shipment.updateMany({ where: { id: shipmentId, status: shipment.status }, data: { status: 'cancelled', cancelledAt: new Date() } });
        if (count !== 1) throw conflict('stale_shipment', 'The shipment changed meanwhile; reload it');
        const order = await tx.order.findUniqueOrThrow({ where: { id: shipment.orderId }, select: { status: true } });
        if (order.status === 'ready_to_ship') {
          await this.transitions.apply(
            { orderId: shipment.orderId, action: 'cancel', actor: { type: 'staff', user: { id: staff.id, permissions: staff.permissions }, ipAddress: staff.ipAddress ?? null }, reasonCode: input.reasonCode, comment: input.comment, metadata: { shipmentId } },
            tx,
          );
        }
        await this.audit.record({ actorId: staff.id, ipAddress: staff.ipAddress ?? null, action: 'shipment.cancelled', entityType: 'shipment', entityId: shipmentId, after: { reasonCode: input.reasonCode, orderCancelled: order.status === 'ready_to_ship' } }, tx);
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
    return this.view(shipmentId);
  }

  private async cancelAtProvider(shipment: { status: string; accountId: string | null; externalId: string | null; trackingNumber: string | null }): Promise<void> {
    if (!shipment.accountId || !shipment.trackingNumber) throw conflict('unsupported', 'This shipment cannot be cancelled at the provider');
    const { adapter, context } = await this.connections.forCall(shipment.accountId);
    const capabilities = adapter.getCapabilities();
    if (!capabilities.operations.cancelShipment || !capabilities.cancel) {
      throw conflict('unsupported', 'This provider does not allow cancelling shipments here: cancel it with the carrier, then record it');
    }
    if (capabilities.cancel.allowedUntil === 'created' && shipment.status !== 'created') throw conflict('cancel_too_late', 'The carrier has the parcel already: it can no longer be cancelled');
    const result = await this.call(() => adapter.cancelShipment(context, { externalId: shipment.externalId, trackingNumber: shipment.trackingNumber ?? '' }));
    if (!result.ok) throw this.providerFailure(result.error);
  }

  private async requestWith(tx: Tx, orderId: string, staff: ShipmentStaff): Promise<string> {
    const [order] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    if (!order) throw new NotFoundException({ message: 'Order not found', code: 'order_not_found' });
    const row = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true, stopDesk: true, shipments: { where: { kind: 'delivery' }, select: { status: true } } } });
    if (row.shipments.some((shipment) => isLive(shipment.status))) throw conflict('live_shipment', 'This order already has a shipment in progress');
    if (!SHIPPABLE_STATUSES.has(row.status)) throw conflict('order_not_shippable', 'Only a confirmed order can be shipped');
    if (!row.shippingAccountId) throw conflict('no_connection', 'This order has no delivery provider');

    const connection = await this.connections.load(row.shippingAccountId);
    if (connection.status !== 'connected') throw conflict('connection_unavailable', 'The delivery connection is not connected');
    if (connection.connectionMode !== 'api') throw conflict('manual_connection', 'This provider is connected manually: record the shipment by hand');
    const { adapter } = await this.connections.forCall(connection.id);
    const capabilities = adapter.getCapabilities();
    if (!capabilities.operations.createShipment || !capabilities.createShipment) throw conflict('unsupported', 'This provider does not create shipments through its API');
    if (!connection.enabledModes.includes(row.deliveryMode) || !capabilities.deliveryModes.includes(row.deliveryMode as DeliveryMode)) {
      throw conflict('mode_unavailable', 'This delivery mode is not available with the provider');
    }
    const destination = await this.destinationOf(tx, connection.providerId, connection.id, row);
    const quote = (row.shippingQuote ?? {}) as { weightGrams?: number; weightSource?: string };
    const weightGrams = quote.weightGrams ?? row.items.reduce((sum, item) => sum + (item.weightGrams ?? GRAMS_PER_UNIT_FALLBACK) * item.quantity, 0);
    const attempt = row.shipments.length + 1;
    const reference = `shipment:${orderId}:${attempt}`;
    const snapshot: RequestSnapshot = {
      reference,
      orderNumber: row.orderNumber,
      destination: { ...destination, addressLine: row.addressLine, deliveryMode: row.deliveryMode as DeliveryMode },
      parcel: { weightGrams, description: row.items.map((item) => `${item.quantity} × ${item.sku}`).join(', ').slice(0, MAX_ERROR_LENGTH), declaredValue: row.subtotal.toFixed(MONEY_DECIMALS) },
      codAmount: row.codAmount.toFixed(MONEY_DECIMALS),
    };
    const created = await tx.shipment.create({
      data: {
        orderId,
        providerId: connection.providerId,
        accountId: connection.id,
        status: 'pending_creation',
        createdVia: 'api',
        deliveryMode: row.deliveryMode,
        stopDeskId: row.stopDeskId,
        codAmount: row.codAmount,
        feeSnapshot: row.shippingFee,
        declaredWeightGrams: weightGrams,
        weightSource: quote.weightSource ?? null,
        requestSnapshot: snapshot as unknown as Prisma.InputJsonValue,
        idempotencyKey: reference,
      },
      select: { id: true },
    });
    await this.outbox.enqueue(tx, { topic: SHIPMENT_CREATE_TOPIC, aggregateType: 'shipment', aggregateId: created.id, payload: { shipmentId: created.id }, dedupKey: `${SHIPMENT_CREATE_TOPIC}:${created.id}`, maxAttempts: SHIPMENT_CREATE_MAX_ATTEMPTS });
    await this.audit.record({ actorId: staff.id, ipAddress: staff.ipAddress ?? null, action: 'shipment.requested', entityType: 'shipment', entityId: created.id, after: { orderId, attempt, provider: connection.provider.code } }, tx);
    return created.id;
  }

  /** The provider's own codes for the order's destination, from confirmed mappings (connection-specific first). */
  private async destinationOf(tx: Tx, providerId: string, connectionId: string, order: { wilayaId: number; communeId: number | null; stopDesk: { externalId: string } | null; deliveryMode: string }) {
    const mappings = await tx.providerLocationMapping.findMany({
      where: { providerId, status: 'confirmed', wilayaId: order.wilayaId, OR: [{ accountId: connectionId }, { accountId: null }], AND: [{ OR: [{ communeId: null }, ...(order.communeId ? [{ communeId: order.communeId }] : [])] }] },
      orderBy: [{ accountId: { sort: 'asc', nulls: 'last' } }],
    });
    const wilaya = mappings.find((mapping) => mapping.communeId === null);
    if (!wilaya) throw conflict('destination_not_mapped', 'This wilaya is not mapped to the provider’s locations yet');
    if (order.deliveryMode === 'stop_desk' && !order.stopDesk) throw conflict('destination_not_mapped', 'Choose a stop desk of this provider');
    return {
      externalWilayaCode: wilaya.externalCode,
      externalCommuneCode: mappings.find((mapping) => mapping.communeId !== null)?.externalCode ?? null,
      externalStopDeskId: order.deliveryMode === 'stop_desk' ? (order.stopDesk?.externalId ?? null) : null,
    };
  }

  /** created + tracking, then T5 (system) when the order still waits for it; one transaction. */
  private async markCreated(shipmentId: string, created: CreatedShipment): Promise<void> {
    await this.prisma.$transaction(
      async (tx) => {
        const { count } = await tx.shipment.updateMany({
          where: { id: shipmentId, status: { in: ['pending_creation', 'creation_unknown'] } },
          data: {
            status: 'created',
            externalId: created.externalId,
            trackingNumber: created.trackingNumber,
            labelUrl: created.labelUrl,
            carrierCost: created.carrierCost,
            validatedAt: new Date(),
            lastError: null,
            // Due for its first tracking poll (the poller skips providers without tracking).
            nextPollAt: new Date(),
          },
        });
        if (count !== 1) return;
        const { orderId } = await tx.shipment.findUniqueOrThrow({ where: { id: shipmentId }, select: { orderId: true } });
        const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true } });
        if (SHIPPABLE_STATUSES.has(order.status)) await this.transitions.apply({ orderId, action: 'mark_ready_to_ship', actor: { type: 'system' }, metadata: { shipmentId } }, tx);
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
  }

  /** Refused: the order and its reservations stay as they are; staff see why and may request again. */
  private async markFailed(shipment: { id: string; orderId: string; order: { orderNumber: string } }, error: ProviderError): Promise<void> {
    await this.prisma.shipment.updateMany({ where: { id: shipment.id, status: { in: ['pending_creation', 'creation_unknown'] } }, data: { status: 'creation_failed', lastError: errorText(error) } });
    await this.alerts.raise({ type: 'delivery_api_failure', severity: 'warning', title: `Shipment for ${shipment.order.orderNumber} refused`, body: errorText(error), entityType: 'shipment', entityId: shipment.id });
  }

  private async markUnknown(shipmentId: string, error: ProviderError): Promise<void> {
    await this.prisma.shipment.updateMany({ where: { id: shipmentId, status: 'pending_creation' }, data: { status: 'creation_unknown', lastError: errorText(error) } });
    await this.alerts.raise({ type: 'delivery_api_failure', severity: 'warning', title: 'Shipment outcome unknown', body: `${errorText(error)} — check the provider before requesting again.`, entityType: 'shipment', entityId: shipmentId });
  }

  /** Found → created; known absent → failed (a new attempt is safe); provider error → stays unknown. */
  private async lookup(shipmentId: string, adapter: ShippingProviderAdapter, context: Parameters<ShippingProviderAdapter['findShipmentByReference']>[0], reference: string): Promise<'found' | 'absent' | 'error'> {
    const result = await this.call(() => adapter.findShipmentByReference(context, reference));
    if (!result.ok) return 'error';
    if (result.value) {
      await this.markCreated(shipmentId, result.value);
      return 'found';
    }
    await this.prisma.shipment.updateMany({ where: { id: shipmentId, status: 'creation_unknown' }, data: { status: 'creation_failed', lastError: 'Not found at the provider' } });
    return 'absent';
  }

  /** A thrown error (network, timeout) after sending means the outcome is unknown. */
  private async call<T>(run: () => Promise<ProviderResult<T>>): Promise<ProviderResult<T>> {
    try {
      return await run();
    } catch (error: unknown) {
      this.logger.warn(`Provider call failed: ${error instanceof Error ? error.message : String(error)}`);
      return { ok: false, error: { kind: 'unknown_outcome', message: 'The provider did not answer in time' } };
    }
  }

  private providerFailure(error: ProviderError): ConflictException | BadGatewayException {
    if (error.kind === 'unsupported') return conflict('unsupported', error.message);
    if (RETRYABLE.has(error.kind) || error.kind === 'unknown_outcome') return new BadGatewayException({ message: 'The provider did not answer: try again later', code: 'provider_unavailable' });
    return conflict('provider_refused', error.message);
  }

  private toView(row: ShipmentRow): ShipmentView {
    const status = row.status as ShipmentStatus;
    return {
      id: row.id,
      orderId: row.orderId,
      status,
      providerName: row.carrierName ?? row.provider.name,
      createdVia: row.createdVia as ShipmentView['createdVia'],
      attempt: attemptOf(row.idempotencyKey),
      trackingNumber: row.trackingNumber,
      trackingUrl: row.trackingUrl,
      labelAvailable: row.labelUrl !== null || (row.trackingNumber !== null && row.createdVia === 'api'),
      cancellable: status === 'created' || (row.createdVia === 'manual' && isLive(status)),
      lastError: row.lastError,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
