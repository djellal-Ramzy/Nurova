import type { NormalizedShipmentStatus, OrderAction, ShipmentStatus } from '@nuvora/contracts';

/**
 * How shipment statuses (spec §8.4) relate to each other and to the order.
 * Pure tables, shared by manual updates (E2) and carrier tracking (E3).
 */

/** The order change a shipment status asks for; null: none (the shipment's own business). */
export const ORDER_ACTION_FOR: Readonly<Record<NormalizedShipmentStatus, OrderAction | null>> = {
  created: null,
  handed_over: 'mark_shipped',
  // Moving means it was handed over: the order is shipped (stock committed) if it was not yet.
  in_transit: 'mark_shipped',
  out_for_delivery: 'mark_out_for_delivery',
  delivery_failed: 'mark_delivery_failed',
  delivered: 'mark_delivered',
  returning: 'start_return',
  returned_to_sender: null,
  cancelled: null,
};

/**
 * Where a manually followed parcel may go next. Forward only (skipping is
 * allowed, a courier may report "delivered" straight away), except the
 * out-for-delivery ↔ failed loop. Delivered, returned and cancelled end it.
 */
export const NEXT_SHIPMENT_STATUSES: Readonly<Record<ShipmentStatus, readonly NormalizedShipmentStatus[]>> = {
  pending_creation: [],
  creation_failed: [],
  creation_unknown: [],
  created: ['handed_over', 'in_transit', 'out_for_delivery', 'delivery_failed', 'delivered', 'returning'],
  handed_over: ['in_transit', 'out_for_delivery', 'delivery_failed', 'delivered', 'returning'],
  in_transit: ['out_for_delivery', 'delivery_failed', 'delivered', 'returning'],
  out_for_delivery: ['in_transit', 'delivery_failed', 'delivered', 'returning'],
  delivery_failed: ['out_for_delivery', 'delivered', 'returning'],
  delivered: [],
  returning: ['returned_to_sender'],
  returned_to_sender: [],
  cancelled: [],
};

/** Statuses staff may record by hand (cancelling has its own action). */
export const MANUAL_EVENT_STATUSES = ['handed_over', 'in_transit', 'out_for_delivery', 'delivery_failed', 'delivered', 'returning', 'returned_to_sender'] as const satisfies readonly NormalizedShipmentStatus[];
export type ManualEventStatus = (typeof MANUAL_EVENT_STATUSES)[number];

export const canMoveTo = (from: string, to: NormalizedShipmentStatus): boolean => (NEXT_SHIPMENT_STATUSES[from as ShipmentStatus] ?? []).includes(to);

/** The shipment's own timestamp a status sets. */
export const TIMESTAMP_FOR: Partial<Readonly<Record<NormalizedShipmentStatus, 'pickedUpAt' | 'deliveredAt' | 'returnedAt'>>> = {
  handed_over: 'pickedUpAt',
  delivered: 'deliveredAt',
  returned_to_sender: 'returnedAt',
};

/** Registered and not ended: the carrier may still report something (polled, webhooks applied). */
export const TRACKED_SHIPMENT_STATUSES = (Object.keys(NEXT_SHIPMENT_STATUSES) as ShipmentStatus[]).filter((status) => NEXT_SHIPMENT_STATUSES[status].length > 0);
