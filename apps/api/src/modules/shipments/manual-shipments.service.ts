import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { ShipmentView } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { OrderTransitionService } from '../orders/order-transition.service.js';
import { ENDED_SHIPMENT_STATUSES } from '../orders/state-machine/shipment-liveness.js';
import { ShipmentEventsService } from './shipment-events.service.js';
import { canMoveTo, type ManualEventStatus } from './shipment-status.js';
import { ShipmentsService, type ShipmentStaff } from './shipments.service.js';

const TRANSACTION_TIMEOUT_MS = 15_000;
const SHIPPABLE_STATUSES: ReadonlySet<string> = new Set(['confirmed', 'preparing']);
const UNIQUE_VIOLATION = 'P2002';
const TRACKING_PLACEHOLDER = '{tracking}';
/** A reported time may be a little in the future (clock drift), not more. */
const FUTURE_TOLERANCE_MS = 300_000;

export type ManualShipmentInput = {
  /** A catalogue provider; the order's own provider when left out. */
  providerId?: string;
  /** The real carrier when it differs from the provider (e.g. a local courier). */
  carrierName?: string | null;
  trackingNumber: string;
  /** A tracking page, or a template with {tracking} in it. */
  trackingUrl?: string | null;
};

export type ManualStatusInput = { status: ManualEventStatus; occurredAt?: string; note?: string | null; reasonCode?: string | null };

const conflict = (code: string, message: string): ConflictException => new ConflictException({ message, code });
const isLive = (status: string): boolean => !(ENDED_SHIPMENT_STATUSES as readonly string[]).includes(status);

/** "https://…/track?n={tracking}" filled in, or the link as given; only https links. */
export const trackingLinkOf = (template: string | null | undefined, trackingNumber: string): string | null => {
  const raw = template?.trim();
  if (!raw) return null;
  const filled = raw.replaceAll(TRACKING_PLACEHOLDER, encodeURIComponent(trackingNumber));
  try {
    const url = new URL(filled);
    if (url.protocol !== 'https:') throw new Error('not https');
    return url.toString();
  } catch {
    throw new BadRequestException({ message: 'Give an https tracking link', code: 'invalid_tracking_url', fields: { trackingUrl: 'Give an https tracking link' } });
  }
};

/**
 * Shipments followed by hand (task E2): a parcel given to a carrier outside
 * any API (manual connection, or any catalogue carrier) and its status
 * updates entered by staff. Recording one is T5; each status update goes
 * through ShipmentEventsService (T8–T13, stock committed once at handover).
 * Only forward moves are accepted (see NEXT_SHIPMENT_STATUSES).
 */
@Injectable()
export class ManualShipmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: ShipmentEventsService,
    private readonly transitions: OrderTransitionService,
    private readonly shipments: ShipmentsService,
    private readonly audit: AuditService,
  ) {}

  async record(orderId: string, input: ManualShipmentInput, staff: ShipmentStaff): Promise<ShipmentView> {
    const trackingNumber = input.trackingNumber.trim();
    if (!trackingNumber) throw new BadRequestException({ message: 'Enter the tracking number', code: 'invalid_tracking', fields: { trackingNumber: 'Enter the tracking number' } });
    const trackingUrl = trackingLinkOf(input.trackingUrl, trackingNumber);
    try {
      const shipmentId = await this.prisma.$transaction(
        async (tx) => {
          const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
          if (!locked) throw new NotFoundException({ message: 'Order not found', code: 'order_not_found' });
          const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { shipments: { where: { kind: 'delivery' }, select: { status: true } } } });
          if (order.shipments.some((shipment) => isLive(shipment.status))) throw conflict('live_shipment', 'This order already has a shipment in progress');
          if (!SHIPPABLE_STATUSES.has(order.status)) throw conflict('order_not_shippable', 'Only a confirmed order can be shipped');
          const providerId = input.providerId ?? order.shippingProviderId;
          if (!providerId) throw new BadRequestException({ message: 'Choose the carrier', code: 'invalid_provider', fields: { providerId: 'Choose the carrier' } });
          const provider = await tx.deliveryProvider.findUnique({ where: { id: providerId }, select: { id: true, code: true } });
          if (!provider) throw new BadRequestException({ message: 'Unknown carrier', code: 'invalid_provider', fields: { providerId: 'Unknown carrier' } });
          const reference = `shipment:${orderId}:${order.shipments.length + 1}`;
          const now = new Date();
          const created = await tx.shipment.create({
            data: {
              orderId,
              providerId: provider.id,
              accountId: input.providerId ? null : order.shippingAccountId,
              status: 'created',
              createdVia: 'manual',
              carrierName: input.carrierName?.trim() || null,
              trackingNumber,
              trackingUrl,
              deliveryMode: order.deliveryMode,
              stopDeskId: order.stopDeskId,
              codAmount: order.codAmount,
              feeSnapshot: order.shippingFee,
              idempotencyKey: reference,
              validatedAt: now,
            },
            select: { id: true },
          });
          await tx.shipmentEvent.create({ data: { shipmentId: created.id, status: 'created', occurredAt: now, source: 'manual' } });
          await this.transitions.apply(
            { orderId, action: 'mark_ready_to_ship', actor: { type: 'staff', user: { id: staff.id, permissions: staff.permissions }, ipAddress: staff.ipAddress ?? null }, metadata: { shipmentId: created.id, manual: true } },
            tx,
          );
          await this.audit.record(
            { actorId: staff.id, ipAddress: staff.ipAddress ?? null, action: 'shipment.manual_recorded', entityType: 'shipment', entityId: created.id, after: { orderId, provider: provider.code, carrierName: input.carrierName ?? null } },
            tx,
          );
          return created.id;
        },
        { timeout: TRANSACTION_TIMEOUT_MS },
      );
      return this.shipments.view(shipmentId);
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === UNIQUE_VIOLATION) {
        const target = JSON.stringify(error.meta?.target ?? '');
        if (target.includes('tracking')) throw conflict('tracking_taken', 'This tracking number is already used for this carrier');
        throw conflict('live_shipment', 'This order already has a shipment in progress');
      }
      throw error;
    }
  }

  /** One status the carrier gave (by phone, on its site…). Only a forward move; the order follows. */
  async updateStatus(shipmentId: string, input: ManualStatusInput, staff: ShipmentStaff): Promise<ShipmentView> {
    const occurredAt = input.occurredAt ? new Date(input.occurredAt) : new Date();
    if (Number.isNaN(occurredAt.getTime()) || occurredAt.getTime() > Date.now() + FUTURE_TOLERANCE_MS) {
      throw new BadRequestException({ message: 'The time cannot be in the future', code: 'invalid_time', fields: { occurredAt: 'The time cannot be in the future' } });
    }
    await this.prisma.$transaction(
      async (tx) => {
        const [shipment] = await tx.$queryRaw<{ id: string; order_id: string; status: string; created_via: string }[]>`
          SELECT id, order_id, status, created_via FROM shipments WHERE id = ${shipmentId}::uuid FOR UPDATE`;
        if (!shipment) throw new NotFoundException({ message: 'Shipment not found', code: 'shipment_not_found' });
        if (shipment.created_via !== 'manual') throw conflict('not_manual', 'This shipment is followed through the carrier’s API');
        if (!canMoveTo(shipment.status, input.status)) throw conflict('invalid_status_sequence', `A shipment that is ${shipment.status.replaceAll('_', ' ')} cannot become ${input.status.replaceAll('_', ' ')}`);
        await this.events.apply(tx, { id: shipment.id, orderId: shipment.order_id }, { status: input.status, occurredAt, source: 'manual', description: input.note?.trim() || null, reasonCode: input.reasonCode ?? null, recordedBy: staff.id });
        await this.audit.record(
          { actorId: staff.id, ipAddress: staff.ipAddress ?? null, action: 'shipment.status_recorded', entityType: 'shipment', entityId: shipmentId, before: { status: shipment.status }, after: { status: input.status, occurredAt: occurredAt.toISOString() } },
          tx,
        );
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
    return this.shipments.view(shipmentId);
  }
}
