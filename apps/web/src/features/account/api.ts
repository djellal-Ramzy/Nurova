import type { ChangePasswordRequest, SessionResponse } from '@nuvora/contracts';
import { authorizedRequest } from '@/features/auth/session/session-store';

/** The caller's own account: apps/api/src/modules/{auth,sessions}. */
export const accountApi = {
  sessions: (): Promise<SessionResponse[]> => authorizedRequest('/sessions'),
  revokeSession: (sessionId: string): Promise<void> =>
    authorizedRequest(`/sessions/${sessionId}`, { method: 'DELETE' }),
  changePassword: (input: ChangePasswordRequest): Promise<void> =>
    authorizedRequest('/auth/change-password', { method: 'PATCH', body: input }),
  /** Revokes every session including this one; the refresh cookie is cleared by the API. */
  logoutEverywhere: (): Promise<void> =>
    authorizedRequest('/auth/logout-all', { method: 'POST', withCredentials: true }),
};

export const accountKeys = {
  sessions: ['account', 'sessions'] as const,
};
