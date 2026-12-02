import type { ShipmentStatus } from '@nuvora/contracts';

/**
 * Shipment statuses as orders see them (shipment status itself is the
 * shipping module's, spec §8.4). A "live" shipment still holds the order;
 * a "registered" one is accepted by the carrier (or recorded manually).
 */

/** No longer holds the order: a new shipment may be requested, the order cancelled. */
export const ENDED_SHIPMENT_STATUSES = ['creation_failed', 'cancelled', 'returned_to_sender'] as const satisfies readonly ShipmentStatus[];

/** Live, but the carrier has not confirmed it yet (or the outcome is unknown). */
export const UNCONFIRMED_SHIPMENT_STATUSES = ['pending_creation', 'creation_unknown'] as const satisfies readonly ShipmentStatus[];

export const NOT_REGISTERED_SHIPMENT_STATUSES: readonly ShipmentStatus[] = [...ENDED_SHIPMENT_STATUSES, ...UNCONFIRMED_SHIPMENT_STATUSES];
