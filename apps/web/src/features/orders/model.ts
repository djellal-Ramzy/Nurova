import type { OrderPublicView, OrderStatus, ShipmentStatus } from '@nuvora/contracts';
import type { Dictionary } from '@/i18n/dictionaries';
import { ApiError, HttpStatus } from '@/services/api/api-error';

type OrderPageCopy = Dictionary['orderPage'];

/** What the guest order page shows: the order, or a request to confirm it with the phone number. */
export type GuestOrderState = { kind: 'order'; view: OrderPublicView } | { kind: 'ask_phone' };

/** No cookie on this device, or a token the API does not accept: the visitor proves it is theirs with the phone (tracking). */
export const resolveGuestOrder = async (
  token: string | undefined,
  fetchOrder: (token: string) => Promise<OrderPublicView | null>,
): Promise<GuestOrderState> => {
  if (!token) return { kind: 'ask_phone' };
  const view = await fetchOrder(token);
  return view ? { kind: 'order', view } : { kind: 'ask_phone' };
};

export const orderStatusLabel = (copy: OrderPageCopy, status: OrderStatus): string => copy.orderStatuses[status];
export const shipmentStatusLabel = (copy: OrderPageCopy, status: ShipmentStatus): string => copy.shipmentStatuses[status];

/** The cancel button is shown only when the API says the customer may cancel now. */
export const canShowCancel = (view: Pick<OrderPublicView, 'canCancel' | 'status'>): boolean => view.canCancel && view.status !== 'cancelled';

export const trackPath = (orderNumber?: string): string => (orderNumber ? `/track-order?${new URLSearchParams({ order: orderNumber }).toString()}` : '/track-order');

/** How a failed tracking lookup reads to the customer. */
export const trackFailureOf = (error: unknown): 'not_found' | 'too_many' | 'other' => {
  if (!(error instanceof ApiError)) return 'other';
  if (error.status === HttpStatus.notFound) return 'not_found';
  if (error.status === HttpStatus.tooManyRequests) return 'too_many';
  return 'other';
};

/** A refused cancel (409): the order moved on since the page was loaded. */
export const isTooLateToCancel = (error: unknown): boolean => error instanceof ApiError && error.status === HttpStatus.conflict;
