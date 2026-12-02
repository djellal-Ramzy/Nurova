import type { CreateReturnRequest, InspectReturnRequest, ReturnListQuery, ReturnsPage, ReturnView } from '@nuvora/contracts';
import { authorizedRequest } from '@/features/auth/session/session-store';

/** Client for apps/api/src/modules/returns. */
export const returnsApi = {
  list: (query: ReturnListQuery): Promise<ReturnsPage> => authorizedRequest('/returns', { query }),
  detail: (id: string): Promise<ReturnView> => authorizedRequest(`/returns/${encodeURIComponent(id)}`),
  create: (orderId: string, body: CreateReturnRequest): Promise<ReturnView> => authorizedRequest(`/orders/${encodeURIComponent(orderId)}/returns`, { method: 'POST', body }),
  receive: (id: string): Promise<ReturnView> => authorizedRequest(`/returns/${encodeURIComponent(id)}/receive`, { method: 'POST', body: {} }),
  inspect: (id: string, body: InspectReturnRequest): Promise<ReturnView> => authorizedRequest(`/returns/${encodeURIComponent(id)}/inspect`, { method: 'POST', body }),
  approve: (id: string): Promise<ReturnView> => authorizedRequest(`/returns/${encodeURIComponent(id)}/approve`, { method: 'POST', body: {} }),
};

export const returnsKeys = {
  all: ['admin-returns'] as const,
  list: (query: ReturnListQuery) => ['admin-returns', 'list', query] as const,
  detail: (id: string) => ['admin-returns', 'detail', id] as const,
};
