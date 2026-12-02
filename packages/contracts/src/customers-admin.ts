import type { OrderStatus } from './orders.js';
import type { RiskLevel } from './risk.js';

/**
 * Back-office customers (phase 5): every customer, with or without an
 * account, known by phone. Segments are computed, never stored.
 */

export const CUSTOMER_SEGMENTS = ['new', 'returning', 'vip', 'at_risk', 'never_delivered'] as const;
export type CustomerSegment = (typeof CUSTOMER_SEGMENTS)[number];

export const CUSTOMER_SORTS = ['last_order', 'delivered_money', 'orders'] as const;
export type CustomerSort = (typeof CUSTOMER_SORTS)[number];

export const CUSTOMER_PAGE_SIZE = 25;
export const CUSTOMER_ORDERS_PAGE_SIZE = 20;
export const CUSTOMER_NOTE_MAX_LENGTH = 2000;

/** `q` matches the name, or the phone in any Algerian format (also a leading part of it). */
export type CustomerListQuery = { q?: string; segment?: CustomerSegment; wilayaId?: number; sort?: CustomerSort; page?: number };

export type CustomerListItem = {
  id: string;
  fullName: string;
  phone: string;
  /** Wilaya of the last order. */
  wilayaName: string | null;
  orders: number;
  delivered: number;
  refused: number;
  deliveredMoney: string;
  lastOrderAt: string | null;
  riskLevel: RiskLevel | 'unknown';
  hasAccount: boolean;
  segments: CustomerSegment[];
};

export type CustomerListPage = { items: CustomerListItem[]; total: number; page: number; pageSize: number };

export type CustomerNoteView = { id: string; body: string; authorName: string | null; createdAt: string };

export type CustomerDetail = CustomerListItem & {
  firstOrderAt: string | null;
  cancelled: number;
  deliveryRate: number | null;
  riskScore: number;
  riskReasons: { key: string; weight: number }[];
  override: 'trusted' | 'blocked' | null;
  watchlisted: boolean;
  accountId: string | null;
  notes: CustomerNoteView[];
};

export type AdminCustomerOrderItem = { id: string; orderNumber: string; createdAt: string; status: OrderStatus; total: string; wilayaName: string };
export type AdminCustomerOrdersPage = { items: AdminCustomerOrderItem[]; total: number; page: number; pageSize: number };

export type AddCustomerNoteRequest = { body: string };
