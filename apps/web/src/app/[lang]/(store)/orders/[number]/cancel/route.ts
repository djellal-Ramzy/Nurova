import { CUSTOMER_CANCEL_REASONS, type CustomerCancelReason } from '@nuvora/contracts';
import type { NextRequest } from 'next/server';
import { isSameOrigin, orderCookieName } from '@/features/checkout/order-completion';
import { cancelGuestOrderWithToken } from '@/features/orders/guest-order-api';
import { ApiError } from '@/services/api/api-error';

const NOT_FOUND = 404;
const FORBIDDEN = 403;
const BAD_GATEWAY = 502;

const reasonOf = (body: unknown): CustomerCancelReason | undefined => {
  const reason = typeof body === 'object' && body !== null ? (body as { reason?: unknown }).reason : undefined;
  return CUSTOMER_CANCEL_REASONS.find((code) => code === reason);
};

/**
 * Cancels a guest order for the browser: adds the token from the order's
 * httpOnly cookie (scripts cannot read it) and relays the API's answer.
 * Same-origin JSON posts only.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ number: string }> }): Promise<Response> {
  if (!isSameOrigin(request.headers.get('origin'), request.nextUrl.origin)) return new Response(null, { status: FORBIDDEN });
  const { number } = await context.params;
  const orderNumber = decodeURIComponent(number);
  const token = request.cookies.get(orderCookieName(orderNumber))?.value;
  if (!token) return Response.json({ code: 'order_not_found' }, { status: NOT_FOUND });
  const body: unknown = await request.json().catch(() => ({}));
  try {
    return Response.json(await cancelGuestOrderWithToken(orderNumber, token, reasonOf(body)));
  } catch (error: unknown) {
    if (error instanceof ApiError && !error.isNetworkError) return Response.json(error.extras, { status: error.status });
    return Response.json({ code: 'unavailable' }, { status: BAD_GATEWAY });
  }
}
