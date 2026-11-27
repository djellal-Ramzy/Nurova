import type {
  AccessTokenResponse,
  CurrentUserResponse,
  LoginRequest,
} from '@nuvora/contracts';
import { ApiError, HttpStatus } from '@/services/api/api-error';
import { httpRequest, type RequestOptions } from '@/services/api/http';
import { csrfHeaders } from './csrf';
import { createSerializedTask } from './serialize';

/**
 * Back-office session, held in memory only.
 *
 * - The access token never touches localStorage, sessionStorage or a
 *   readable cookie; a reload restores it through the HttpOnly refresh cookie.
 * - The refresh cookie is invisible to JavaScript and only sent to /api/auth.
 */
export type SessionState =
  | { status: 'unknown' }
  | { status: 'anonymous'; reason: 'signed-out' | 'expired' | 'no-session' }
  | { status: 'authenticated'; accessToken: string; user: CurrentUserResponse };

type Listener = () => void;

const REFRESH_LOCK = 'nuvora:auth-refresh';

/** One shared object: useSyncExternalStore requires a stable server snapshot. */
const UNKNOWN_STATE: SessionState = { status: 'unknown' };

let state: SessionState = UNKNOWN_STATE;
const listeners = new Set<Listener>();

const setState = (next: SessionState): void => {
  state = next;
  listeners.forEach((listener) => listener());
};

export const sessionStore = {
  getSnapshot: (): SessionState => state,
  getServerSnapshot: (): SessionState => UNKNOWN_STATE,
  subscribe: (listener: Listener): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

const applyGrant = (grant: AccessTokenResponse): CurrentUserResponse => {
  setState({ status: 'authenticated', accessToken: grant.accessToken, user: grant.user });
  return grant.user;
};

const isUnauthorized = (error: unknown): boolean =>
  error instanceof ApiError && error.status === HttpStatus.unauthorized;

/** Rotates the refresh cookie. Resolves to null when there is no valid session. */
const refreshSession = createSerializedTask(REFRESH_LOCK, async (): Promise<CurrentUserResponse | null> => {
  try {
    const grant = await httpRequest<AccessTokenResponse>('/auth/refresh', {
      method: 'POST',
      headers: csrfHeaders(),
      withCredentials: true,
    });
    return applyGrant(grant);
  } catch (error: unknown) {
    const rejected =
      isUnauthorized(error) || (error instanceof ApiError && error.status === HttpStatus.forbidden);
    if (!rejected) throw error;
    return null;
  }
});

/** Called once when the back office mounts: turns the refresh cookie into an in-memory session. */
export const restoreSession = async (): Promise<SessionState> => {
  if (state.status === 'authenticated') return state;
  const user = await refreshSession();
  if (!user) setState({ status: 'anonymous', reason: 'no-session' });
  return state;
};

export const signIn = async (credentials: LoginRequest): Promise<CurrentUserResponse> => {
  const grant = await httpRequest<AccessTokenResponse>('/auth/login', {
    method: 'POST',
    body: credentials,
    withCredentials: true,
  });
  return applyGrant(grant);
};

/** Revokes this device's session server-side, then forgets it locally whatever the outcome. */
export const signOut = async (): Promise<void> => {
  try {
    await httpRequest<void>('/auth/logout', {
      method: 'POST',
      headers: csrfHeaders(),
      withCredentials: true,
    });
  } finally {
    setState({ status: 'anonymous', reason: 'signed-out' });
  }
};

/** Local-only sign-out, after the server already revoked the session (logout-all, own revoke). */
export const forgetSession = (reason: 'signed-out' | 'expired'): void =>
  setState({ status: 'anonymous', reason });

const withBearer = (options: RequestOptions, token: string): RequestOptions => ({
  ...options,
  headers: { ...options.headers, Authorization: `Bearer ${token}` },
});

/**
 * Authenticated request. On a 401 the access token is refreshed once and the
 * request replayed; if that fails the session is over and the caller sees the 401.
 */
export const authorizedRequest = async <TResponse>(
  path: string,
  options: RequestOptions = {},
): Promise<TResponse> => {
  const current = state.status === 'authenticated' ? state.accessToken : null;
  if (!current) {
    forgetSession('expired');
    throw new ApiError({ status: HttpStatus.unauthorized, messages: [], code: null, violations: [] });
  }

  try {
    return await httpRequest<TResponse>(path, withBearer(options, current));
  } catch (error: unknown) {
    if (!isUnauthorized(error)) throw error;
  }

  const user = await refreshSession();
  const renewed = state.status === 'authenticated' ? state.accessToken : null;
  if (!user || !renewed) {
    forgetSession('expired');
    throw new ApiError({ status: HttpStatus.unauthorized, messages: [], code: null, violations: [] });
  }
  return httpRequest<TResponse>(path, withBearer(options, renewed));
};

/** Re-reads the caller's profile and permissions (they are live server-side). */
export const reloadCurrentUser = async (): Promise<CurrentUserResponse> => {
  const user = await authorizedRequest<CurrentUserResponse>('/auth/me');
  if (state.status === 'authenticated') setState({ ...state, user });
  return user;
};
