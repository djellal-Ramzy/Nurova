import type {
  CheckoutQuote,
  CheckoutQuoteRequest,
  CommuneOption,
  DeliveryOptionsResponse,
  PlacedOrderResponse,
  PlaceOrderRequest,
  WilayaOption,
} from '@nuvora/contracts';
import { cartCsrfHeaders, cartRequest } from '@/features/cart/cart-client';
import { httpRequest } from '@/services/api/http';

/** Wilayas and communes from the store's own reference tables (no carrier call). */
export const getWilayas = (): Promise<WilayaOption[]> => httpRequest('/geo/wilayas');

export const getCommunes = (wilayaId: number): Promise<CommuneOption[]> => httpRequest(`/geo/wilayas/${encodeURIComponent(String(wilayaId))}/communes`);

/** Delivery choices for an address, from local coverage and rates. */
export const getDeliveryOptions = (destination: { wilayaId: number; communeId: number }, subtotal: string | null): Promise<DeliveryOptionsResponse> =>
  httpRequest('/checkout/delivery-options', { query: { ...destination, subtotal } });

/** Server prices and fee for what the customer chose; also hands out the quote token. Carries the cart cookie (cart source). */
export const requestQuote = (body: CheckoutQuoteRequest): Promise<CheckoutQuote> =>
  cartRequest('/checkout/quote', { method: 'POST', body });

/**
 * Places the order. `idempotencyKey` belongs to one attempt: a retry after a
 * lost answer sends the same key (the server replays its first answer), a new
 * attempt after a refusal sends a new one.
 */
export const placeOrder = async (body: PlaceOrderRequest, idempotencyKey: string): Promise<PlacedOrderResponse> => {
  const csrf = await cartCsrfHeaders(body.locale);
  return cartRequest('/checkout/orders', { method: 'POST', body, headers: { ...csrf, 'Idempotency-Key': idempotencyKey } });
};
