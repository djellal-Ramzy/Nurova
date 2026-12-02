/** Reasons a staff member can give for a manual stock change. */
export const STAFF_STOCK_REASONS = ['received', 'correction', 'damage', 'adjustment'] as const;
export type StaffStockReason = (typeof STAFF_STOCK_REASONS)[number];

/** Every reason a movement can carry; the others are written by orders and returns. */
export type StockReason = StaffStockReason | 'sale' | 'return_restock' | 'transfer' | 'bundle_component';

/** Stock of one variant at the default location (back office only: never public). */
export type InventoryLevel = {
  variantId: string;
  onHand: number;
  reserved: number;
  available: number;
  lowStockThreshold: number | null;
};

export type StockAdjustmentRequest = {
  variantId: string;
  reason: StaffStockReason;
  note?: string;
} & ({ delta: number; setTo?: never } | { setTo: number; delta?: never });

export type StockMovementView = {
  id: string;
  delta: number;
  reason: StockReason;
  note: string | null;
  referenceType: string | null;
  referenceId: string | null;
  actor: { id: string; email: string; fullName: string } | null;
  createdAt: string;
};

export type StockMovementsPage = {
  items: StockMovementView[];
  total: number;
  page: number;
  pageSize: number;
};
