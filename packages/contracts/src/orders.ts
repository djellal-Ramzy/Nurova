/**
 * Order lifecycle vocabulary shared by the API and the web. The database
 * enforces the same lists with CHECK constraints (migration 0022).
 * Order, shipment, payment, confirmation and return statuses are separate.
 */

export const ORDER_STATUSES = [
  'awaiting_confirmation',
  'confirmed',
  'preparing',
  'ready_to_ship',
  'shipped',
  'out_for_delivery',
  'delivered',
  'failed_delivery',
  'returning',
  'returned',
  'cancelled',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const CONFIRMATION_STATUSES = ['awaiting', 'in_progress', 'callback', 'manual_review', 'confirmed', 'cancelled'] as const;
export type ConfirmationStatus = (typeof CONFIRMATION_STATUSES)[number];

export const PAYMENT_STATUSES = ['unpaid', 'collected', 'paid', 'failed', 'refunded', 'voided'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const CONFIRMATION_METHODS = ['staff_call', 'phone_code', 'whatsapp', 'auto_policy'] as const;
export type ConfirmationMethod = (typeof CONFIRMATION_METHODS)[number];

/** Who changed an order (order_status_history.source). */
export const ORDER_ACTOR_TYPES = ['staff', 'customer', 'system', 'carrier'] as const;
export type OrderActorType = (typeof ORDER_ACTOR_TYPES)[number];

/** Every status change an actor can ask for (creation, "place", is OrderCreationService's alone). */
export const ORDER_ACTIONS = [
  'confirm',
  'cancel',
  'start_preparing',
  'mark_ready_to_ship',
  'mark_shipped',
  'mark_out_for_delivery',
  'mark_delivered',
  'mark_delivery_failed',
  'start_return',
  'mark_returned',
] as const;
export type OrderAction = (typeof ORDER_ACTIONS)[number];

export const CANCEL_REASONS = [
  'customer_request',
  'too_expensive',
  'delay',
  'ordered_elsewhere',
  'mistake',
  'changed_mind',
  'misunderstood',
  'unreachable',
  'duplicate',
  'out_of_stock',
  'fraud',
] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];

/** Why a parcel came back (start_return); "refused" counts as a refusal in the customer's history. */
export const RETURN_REASONS = ['refused', 'unreachable', 'wrong_address', 'other'] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];
