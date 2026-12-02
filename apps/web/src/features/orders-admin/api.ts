import type { AdminOrderDetail, AdminOrderListPage, EditOrderRequest, OrderListFilters, OrderListQuery, TransitionOrderRequest } from '@nuvora/contracts';
import { authorizedRequest } from '@/features/auth/session/session-store';

/** Client for apps/api/src/modules/orders (back office) and the order notes of the confirmation module. */
export const ordersApi = {
  list: (query: OrderListQuery): Promise<AdminOrderListPage> => authorizedRequest('/orders', { query }),
  detail: (id: string): Promise<AdminOrderDetail> => authorizedRequest(`/orders/${encodeURIComponent(id)}`),
  transition: (id: string, body: TransitionOrderRequest): Promise<AdminOrderDetail> => authorizedRequest(`/orders/${encodeURIComponent(id)}/transitions`, { method: 'POST', body }),
  edit: (id: string, body: EditOrderRequest): Promise<AdminOrderDetail> => authorizedRequest(`/orders/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  addNote: (id: string, body: string): Promise<void> => authorizedRequest(`/orders/${encodeURIComponent(id)}/notes`, { method: 'POST', body: { body } }),
  /** The CSV text (the API answers text/csv). */
  export: (filters: OrderListFilters): Promise<string> => authorizedRequest('/orders/export', { method: 'POST', body: filters }),
};

export const ordersKeys = {
  all: ['admin-orders'] as const,
  list: (query: OrderListQuery) => ['admin-orders', 'list', query] as const,
  detail: (id: string) => ['admin-orders', 'detail', id] as const,
};
