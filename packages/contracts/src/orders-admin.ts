import type { ConfirmationStatus, OrderAction, OrderStatus, PaymentStatus } from './orders.js';
import type { RiskLevel, RiskReason } from './risk.js';
import type { ReturnKind, ReturnStatus } from './returns.js';
import type { DeliveryMode, ShipmentStatus } from './shipping.js';

/**
 * Back-office orders (spec §16): list with tabs, filters and search, detail
 * with a merged timeline and the actions the caller may take, edits and
 * export. The server re-checks every action; `allowedActions` only drives
 * the interface.
 */

/** Work queues over the order list; "all" applies no status filter. */
export const ORDER_LIST_TABS = ['all', 'to_confirm', 'callbacks', 'held', 'confirmed', 'preparing', 'ready_to_ship', 'in_transit', 'delivered', 'returns', 'cancelled'] as const;
export type OrderListTab = (typeof ORDER_LIST_TABS)[number];

export const ORDER_LIST_SORTS = ['newest', 'oldest', 'total_desc'] as const;
export type OrderListSort = (typeof ORDER_LIST_SORTS)[number];

/** Filters combine (AND). `q` matches the order number, the phone in any format, or the name. */
export type OrderListFilters = {
  tab?: OrderListTab;
  status?: OrderStatus;
  confirmationStatus?: ConfirmationStatus;
  riskLevel?: RiskLevel;
  wilayaId?: number;
  providerId?: string;
  deliveryMode?: DeliveryMode;
  /** ISO dates, inclusive bounds on the order's creation time. */
  from?: string;
  to?: string;
  q?: string;
};

export type OrderListQuery = OrderListFilters & { sort?: OrderListSort; page?: number; pageSize?: number };

export type AdminOrderListItem = {
  id: string;
  orderNumber: string;
  createdAt: string;
  status: OrderStatus;
  confirmationStatus: ConfirmationStatus;
  paymentStatus: PaymentStatus;
  customerName: string;
  phone: string;
  wilayaName: string;
  communeName: string | null;
  deliveryMode: DeliveryMode;
  providerName: string | null;
  itemCount: number;
  total: string;
  riskLevel: RiskLevel | null;
  held: boolean;
  callbackAt: string | null;
};

export type AdminOrderListPage = { items: AdminOrderListItem[]; total: number; page: number; pageSize: number };

export type AdminOrderTimelineEntry =
  | { kind: 'status'; at: string; field: 'status' | 'confirmation_status' | 'payment_status' | 'fulfillment_status'; from: string | null; to: string; source: string; actorName: string | null; reasonCode: string | null; comment: string | null }
  | { kind: 'call'; at: string; attemptNo: number; outcome: string; agentName: string | null; durationSec: number | null; callbackAt: string | null; note: string | null }
  | { kind: 'note'; at: string; body: string; authorName: string | null }
  | { kind: 'shipment'; at: string; status: string; description: string | null; location: string | null; trackingNumber: string | null };

export type AdminOrderItem = {
  id: string;
  variantId: string | null;
  productTitle: string;
  variantTitle: string | null;
  sku: string;
  quantity: number;
  unitPrice: string;
  lineTotal: string;
  weightGrams: number | null;
  /** The store default parcel weight was used for this line. */
  weightIsDefault: boolean;
  /** Delivered units not yet claimed by a return (what a customer return may still include). */
  returnableQty: number;
};

export type AdminOrderShipment = {
  id: string;
  status: ShipmentStatus;
  providerName: string;
  trackingNumber: string | null;
  trackingUrl: string | null;
  createdAt: string;
};

export type AdminOrderDetail = {
  id: string;
  orderNumber: string;
  /** Send back as expectedVersion with edits and transitions (409 stale_order on mismatch). */
  version: number;
  createdAt: string;
  source: string;
  locale: string;
  status: OrderStatus;
  confirmationStatus: ConfirmationStatus;
  paymentStatus: PaymentStatus;
  confirmationMethod: string | null;
  holdReason: string | null;
  callbackAt: string | null;
  phoneVerifiedAt: string | null;
  customer: { id: string; fullName: string; phone: string; phoneAlt: string | null; email: string | null; totalOrders: number; deliveredOrders: number; refusedOrders: number };
  delivery: { mode: DeliveryMode; wilayaId: number; wilayaName: string; communeId: number | null; communeName: string | null; addressLine: string | null; stopDeskName: string | null; providerName: string | null };
  items: AdminOrderItem[];
  /** At least one line used the store default weight. */
  usesDefaultWeight: boolean;
  totals: { subtotal: string; discountTotal: string; shippingFee: string; total: string; codAmount: string };
  customerNote: string | null;
  cancelReason: string | null;
  risk: { level: RiskLevel | null; score: number | null; reasons: RiskReason[]; assessedAt: string | null };
  shipments: AdminOrderShipment[];
  timeline: AdminOrderTimelineEntry[];
  /** What the caller may ask for now (status and permissions). */
  allowedActions: OrderAction[];
  /** Edits are possible: awaiting confirmation, confirmed or preparing, and nothing at a carrier. */
  editable: boolean;
  /** The caller may record a return now (a parcel coming back, or delivered units left). Orders become "returned" only through returns. */
  returnable: boolean;
  returns: { id: string; kind: ReturnKind; status: ReturnStatus; createdAt: string }[];
};

export type TransitionOrderRequest = { action: OrderAction; expectedVersion: number; reasonCode?: string; comment?: string };

/** Any subset; lines replace the order's lines. Unit prices are kept unless `reprice`. */
export type EditOrderRequest = {
  expectedVersion: number;
  customer?: { fullName?: string; phone?: string; phoneAlt?: string | null };
  destination?: { wilayaId: number; communeId: number; addressLine?: string | null };
  shipping?: { deliveryMode: DeliveryMode; connectionId?: string; stopDeskId?: string };
  items?: { variantId: string; quantity: number }[];
  /** Price every line at today's prices (tiers included) instead of keeping the order's. */
  reprice?: boolean;
  /**
   * The edit takes the subtotal under the discount's minimum: without this,
   * the edit answers 409 discount_removal (discountRemoved, the new totals)
   * and changes nothing; with it, the discount is removed for good.
   */
  confirmDiscountRemoval?: boolean;
};

/** Export: the same filters as the list, at most ORDER_EXPORT_MAX_ROWS rows, as CSV. */
export const ORDER_EXPORT_MAX_ROWS = 5000;
