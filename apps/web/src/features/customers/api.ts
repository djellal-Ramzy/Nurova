import type { AdminCustomerOrdersPage, CustomerDetail, CustomerListPage, CustomerListQuery } from '@nuvora/contracts';
import { authorizedRequest } from '@/features/auth/session/session-store';

const path = (id: string): string => `/customers/${encodeURIComponent(id)}`;

/** Client for apps/api/src/modules/customers-admin. */
export const customersApi = {
  list: (query: CustomerListQuery): Promise<CustomerListPage> => authorizedRequest('/customers', { query }),
  detail: (id: string): Promise<CustomerDetail> => authorizedRequest(path(id)),
  orders: (id: string, page: number): Promise<AdminCustomerOrdersPage> => authorizedRequest(`${path(id)}/orders`, { query: { page } }),
  addNote: (id: string, body: string): Promise<void> => authorizedRequest(`${path(id)}/notes`, { method: 'POST', body: { body } }),
};

export const customersKeys = {
  all: ['customers'] as const,
  list: (query: CustomerListQuery) => ['customers', 'list', query] as const,
  detail: (id: string) => ['customers', 'detail', id] as const,
  orders: (id: string, page: number) => ['customers', 'orders', id, page] as const,
};
