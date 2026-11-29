import type { ConfirmationQueueItem, RecordCallRequest, RecordCallResult } from '@nuvora/contracts';
import { authorizedRequest } from '@/features/auth/session/session-store';

/** Client for apps/api/src/modules/confirmation (call queue). */
export const callQueueApi = {
  /** Claims the next order for the caller; undefined (204) when the queue is empty. */
  next: (): Promise<ConfirmationQueueItem | undefined> => authorizedRequest('/orders/confirmation-queue/next'),
  release: (orderId: string): Promise<void> => authorizedRequest(`/orders/${encodeURIComponent(orderId)}/confirmation-queue/release`, { method: 'POST' }),
  recordCall: (orderId: string, body: RecordCallRequest): Promise<RecordCallResult> => authorizedRequest(`/orders/${encodeURIComponent(orderId)}/calls`, { method: 'POST', body }),
};
