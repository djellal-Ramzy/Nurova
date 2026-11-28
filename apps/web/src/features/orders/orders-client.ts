import type { CustomerCancelReason, OrderPublicView, OrderTrackingView } from '@nuvora/contracts';
import { customerAuthorizedRequest } from '@/features/customer-auth/session/customer-session-store';
import { localizePath, type Locale } from '@/i18n/config';
import { ApiError } from '@/services/api/api-error';
import { httpRequest } from '@/services/api/http';

/** Browser: asks this web app's route handler, which adds the cookie token (never readable by scripts). */
export const cancelGuestOrder = async (locale: Locale, orderNumber: string, reason: CustomerCancelReason | undefined): Promise<OrderPublicView> => {
  const response = await fetch(localizePath(locale, `/orders/${encodeURIComponent(orderNumber)}/cancel`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(reason ? { reason } : {}),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError({ status: response.status, messages: [], code: null, violations: [], extras: typeof payload === 'object' && payload !== null ? (payload as Record<string, unknown>) : {} });
  return payload as OrderPublicView;
};

/** Browser: public tracking by number and phone. */
export const trackOrder = (orderNumber: string, phone: string): Promise<OrderTrackingView> => httpRequest('/track', { method: 'POST', body: { orderNumber, phone } });

/** Browser, signed in: one of the account's orders. */
export const getAccountOrder = (orderNumber: string): Promise<OrderPublicView> => customerAuthorizedRequest(`/customer/me/orders/${encodeURIComponent(orderNumber)}`);

export const cancelAccountOrder = (orderNumber: string, reason: CustomerCancelReason | undefined): Promise<OrderPublicView> =>
  customerAuthorizedRequest(`/customer/me/orders/${encodeURIComponent(orderNumber)}/cancel`, { method: 'POST', body: reason ? { reason } : {} });
