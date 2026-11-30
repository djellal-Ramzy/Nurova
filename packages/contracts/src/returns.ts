/**
 * Returns (spec §11): a parcel coming back (refused or undeliverable) or
 * goods a customer sends back after delivery. Received → inspected (a
 * condition per line) → approved (inventory.adjust), and only approval moves
 * stock: sellable back to MAIN, damaged to DAMAGED, missing written off.
 */

export const RETURN_KINDS = ['refusal', 'failed_delivery', 'customer_return', 'exchange'] as const;
export type ReturnKind = (typeof RETURN_KINDS)[number];

export const RETURN_STATUSES = ['announced', 'in_transit', 'received', 'inspected', 'restocked', 'written_off'] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];

/** Still waiting for staff: the back-office list's default view. */
export const OPEN_RETURN_STATUSES = ['announced', 'in_transit', 'received', 'inspected'] as const satisfies readonly ReturnStatus[];

export const RETURN_CONDITIONS = ['sellable', 'damaged', 'missing'] as const;
export type ReturnCondition = (typeof RETURN_CONDITIONS)[number];

export type ReturnDisposition = 'restock' | 'damaged_stock' | 'write_off';

/** Why a delivered customer sends goods back. */
export const CUSTOMER_RETURN_REASONS = ['wrong_item', 'damaged', 'changed_mind', 'other'] as const;
export type CustomerReturnReason = (typeof CUSTOMER_RETURN_REASONS)[number];

export type ReturnItemView = {
  id: string;
  orderItemId: string;
  variantId: string;
  sku: string;
  title: string;
  quantity: number;
  condition: ReturnCondition | null;
  disposition: ReturnDisposition | null;
};

export type ReturnView = {
  id: string;
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  kind: ReturnKind;
  status: ReturnStatus;
  reason: string | null;
  note: string | null;
  items: ReturnItemView[];
  createdAt: string;
  receivedAt: string | null;
  inspectedAt: string | null;
  approvedAt: string | null;
  approvedByName: string | null;
};

export type ReturnListItem = Omit<ReturnView, 'items' | 'note'> & { itemCount: number };

export type ReturnsPage = { items: ReturnListItem[]; total: number; page: number; pageSize: number };

export type ReturnListQuery = { status?: ReturnStatus | 'open'; orderId?: string; page?: number };

/**
 * A parcel coming back (order "returning"): every shipped line, `items`
 * ignored. A customer return (order "delivered"): the lines and quantities
 * sent back, a reason required.
 */
export type CreateReturnRequest = {
  items?: { orderItemId: string; quantity: number }[];
  reason?: CustomerReturnReason;
  note?: string;
};

/** A condition for every line of the return. */
export type InspectReturnRequest = { items: { id: string; condition: ReturnCondition }[]; note?: string };
