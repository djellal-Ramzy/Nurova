import { ORDER_TOKEN_HEADER, type CustomerCancelReason, type OrderPublicView } from '@nuvora/contracts';
import { ApiError, HttpStatus } from '@/services/api/api-error';
import { httpRequest } from '@/services/api/http';

/** Server-side calls with a guest's order token (read from its httpOnly cookie; never sent to the browser). */

/** Server only: the guest's order, read with the token from its httpOnly cookie. Null when the API does not recognise it. */
export const fetchGuestOrder = async (orderNumber: string, token: string): Promise<OrderPublicView | null> => {
  try {
    return await httpRequest<OrderPublicView>(`/order-access/${encodeURIComponent(orderNumber)}`, { headers: { [ORDER_TOKEN_HEADER]: token } });
  } catch (error: unknown) {
    if (error instanceof ApiError && error.status === HttpStatus.notFound) return null;
    throw error;
  }
};

/** Server only: cancels a guest order with its cookie token. */
export const cancelGuestOrderWithToken = (orderNumber: string, token: string, reason: CustomerCancelReason | undefined): Promise<OrderPublicView> =>
  httpRequest(`/order-access/${encodeURIComponent(orderNumber)}/cancel`, { method: 'POST', body: reason ? { reason } : {}, headers: { [ORDER_TOKEN_HEADER]: token } });
