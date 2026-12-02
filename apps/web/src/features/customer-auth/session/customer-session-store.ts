import type { CustomerAccessTokenResponse, CustomerProfileResponse, LoginRequest } from '@nuvora/contracts';
import { createSerializedTask } from '@/features/auth/session/serialize';
import { ApiError, HttpStatus } from '@/services/api/api-error';
import { httpRequest, type RequestOptions } from '@/services/api/http';
import { customerCsrfHeaders } from './customer-csrf';

/**
 * Storefront customer session, held in memory only, entirely separate from
 * the back-office session (other endpoints, cookies, lock and state).
 * A reload restores it through the HttpOnly `nv_crt` refresh cookie.
 */
export type CustomerSessionState =
  | { status: 'unknown' }
  | { status: 'anonymous'; reason: 'signed-out' | 'expired' | 'no-session' }
  | { status: 'authenticated'; accessToken: string; customer: CustomerProfileResponse };

type Listener = () => void;

const REFRESH_LOCK = 'nuvora:customer-refresh';

/** One shared object: useSyncExternalStore requires a stable server snapshot. */
const UNKNOWN_STATE: CustomerSessionState = { status: 'unknown' };

let state: CustomerSessionState = UNKNOWN_STATE;
const listeners = new Set<Listener>();

const setState = (next: CustomerSessionState): void => {
  state = next;
  listeners.forEach((listener) => listener());
};

export const customerSessionStore = {
  getSnapshot: (): CustomerSessionState => state,
  getServerSnapshot: (): CustomerSessionState => UNKNOWN_STATE,
  subscribe: (listener: Listener): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/** Turns a sign-in, verification or refresh answer into the in-memory session. */
export const applyCustomerGrant = (grant: CustomerAccessTokenResponse): CustomerProfileResponse => {
  setState({ status: 'authenticated', accessToken: grant.accessToken, customer: grant.customer });
  return grant.customer;
};

const unauthorized = (): ApiError => new ApiError({ status: HttpStatus.unauthorized, messages: [], code: null, violations: [] });

const isRejected = (error: unknown): boolean =>
  error instanceof ApiError && (error.status === HttpStatus.unauthorized || error.status === HttpStatus.forbidden);

/** Rotates the refresh cookie (one at a time, across tabs). Null when there is no valid session. */
const refreshSession = createSerializedTask(REFRESH_LOCK, async (): Promise<CustomerProfileResponse | null> => {
  try {
    const grant = await httpRequest<CustomerAccessTokenResponse>('/customer/auth/refresh', {
      method: 'POST',
      headers: customerCsrfHeaders(),
      withCredentials: true,
    });
    return applyCustomerGrant(grant);
  } catch (error: unknown) {
    if (!isRejected(error)) throw error;
    return null;
  }
});

export const restoreCustomerSession = async (): Promise<CustomerSessionState> => {
  if (state.status === 'authenticated') return state;
  const customer = await refreshSession();
  if (!customer) setState({ status: 'anonymous', reason: 'no-session' });
  return state;
};

export const customerSignIn = async (credentials: LoginRequest): Promise<CustomerProfileResponse> =>
  applyCustomerGrant(
    await httpRequest<CustomerAccessTokenResponse>('/customer/auth/login', { method: 'POST', body: credentials, withCredentials: true }),
  );

/** Revokes this device's session server-side, then forgets it locally whatever the outcome. */
export const customerSignOut = async (): Promise<void> => {
  try {
    await httpRequest<void>('/customer/auth/logout', { method: 'POST', headers: customerCsrfHeaders(), withCredentials: true });
  } finally {
    setState({ status: 'anonymous', reason: 'signed-out' });
  }
};

export const forgetCustomerSession = (reason: 'signed-out' | 'expired'): void => setState({ status: 'anonymous', reason });

/** Keeps the profile in the session current after a change (name, consent, onboarding). */
export const updateCustomerProfile = (customer: CustomerProfileResponse): void => {
  if (state.status === 'authenticated') setState({ ...state, customer });
};

const withBearer = (options: RequestOptions, token: string): RequestOptions => ({
  ...options,
  headers: { ...options.headers, Authorization: `Bearer ${token}` },
});

/** Authenticated customer request: on a 401, one refresh and one replay; otherwise the session is over. */
export const customerAuthorizedRequest = async <TResponse>(path: string, options: RequestOptions = {}): Promise<TResponse> => {
  const current = state.status === 'authenticated' ? state.accessToken : null;
  if (!current) {
    forgetCustomerSession('expired');
    throw unauthorized();
  }
  try {
    return await httpRequest<TResponse>(path, withBearer(options, current));
  } catch (error: unknown) {
    if (!(error instanceof ApiError && error.status === HttpStatus.unauthorized)) throw error;
  }
  const customer = await refreshSession();
  const renewed = state.status === 'authenticated' ? state.accessToken : null;
  if (!customer || !renewed) {
    forgetCustomerSession('expired');
    throw unauthorized();
  }
  return httpRequest<TResponse>(path, withBearer(options, renewed));
};
