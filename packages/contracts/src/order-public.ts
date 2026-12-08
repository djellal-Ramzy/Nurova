import type { CancelReason, OrderStatus } from './orders.js';
import type { DeliveryMode, ShipmentStatus } from './shipping.js';

/**
 * An order as its customer sees it (spec §13, §17): a guest with the access
 * token of the order (header `x-order-token`, kept by the web in the httpOnly
 * cookie `nv_order_<number>`), or the signed-in account that placed it.
 * Nothing internal: no cost, carrier cost, risk, staff notes, agent, IP or ids.
 */

/** Reasons a customer may give when cancelling; staff-only reasons (fraud, unreachable…) are refused. */
export const CUSTOMER_CANCEL_REASONS = ['customer_request', 'too_expensive', 'delay', 'ordered_elsewhere', 'mistake', 'changed_mind'] as const satisfies readonly CancelReason[];
export type CustomerCancelReason = (typeof CUSTOMER_CANCEL_REASONS)[number];

export type OrderPublicItem = {
  title: string;
  variantTitle: string | null;
  options: { name: string; value: string }[];
  imageUrl: string | null;
  quantity: number;
  unitPrice: string;
  lineTotal: string;
};

/** One step of the order's status history: when it reached each status (no actor, reason or comment). */
export type OrderTimelineEntry = { status: OrderStatus; at: string };

export type OrderPublicView = {
  orderNumber: string;
  status: OrderStatus;
  createdAt: string;
  locale: string;
  items: OrderPublicItem[];
  currency: 'DZD';
  subtotal: string;
  discountTotal: string;
  /** The basket discount lines that make up discountTotal (label in the order language). */
  discounts: { label: string; amount: string }[];
  shippingFee: string;
  total: string;
  /** Cash to hand over on delivery. */
  codAmount: string;
  paymentMethod: string;
  delivery: {
    mode: DeliveryMode;
    providerName: string | null;
    stopDesk: { name: string; address: string | null } | null;
    fullName: string;
    phone: string;
    phoneAlt: string | null;
    wilayaName: string;
    communeName: string | null;
    addressLine: string | null;
  };
  /** The customer's own note at checkout. */
  note: string | null;
  timeline: OrderTimelineEntry[];
  /** The customer may cancel now (awaiting confirmation, or confirmed with nothing at a carrier). */
  canCancel: boolean;
};

export type CancelOrderRequest = { reason?: CustomerCancelReason };

/** Header carrying a guest's order access token. */
export const ORDER_TOKEN_HEADER = 'x-order-token';

/**
 * Order tracking by number and phone (spec §13): a smaller view than the
 * order page, safe to show to anyone who knows both. No name, commune,
 * address line or full phone.
 */
export type TrackOrderRequest = { orderNumber: string; phone: string };

export type TrackingShipmentEvent = { status: ShipmentStatus; at: string; location: string | null };

export type OrderTrackingView = {
  orderNumber: string;
  status: OrderStatus;
  createdAt: string;
  wilayaName: string;
  /** Only the last two digits are shown, e.g. "+213 ••••••• 56". */
  maskedPhone: string;
  deliveryMode: DeliveryMode;
  items: { title: string; variantTitle: string | null; quantity: number; lineTotal: string }[];
  currency: 'DZD';
  shippingFee: string;
  total: string;
  codAmount: string;
  timeline: OrderTimelineEntry[];
  /** The parcel once a carrier has it (or it is shipped manually); null before. */
  shipment: {
    carrierName: string;
    trackingNumber: string | null;
    /** The carrier's public tracking page, when known. */
    trackingUrl: string | null;
    status: ShipmentStatus;
    events: TrackingShipmentEvent[];
  } | null;
};
