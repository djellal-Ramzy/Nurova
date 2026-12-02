import type { SettingsNamespace, SettingsResponse, SettingsUpdateRequest } from '@nuvora/contracts';
import { authorizedRequest } from '@/features/auth/session/session-store';

/** The settings namespaces edited on Settings → Order confirmation. */
export const CONFIRMATION_NAMESPACES = ['confirmation', 'phone_verification', 'auto_confirmation'] as const;
export type ConfirmationNamespace = (typeof CONFIRMATION_NAMESPACES)[number];

/** Client for apps/api/src/modules/settings (GET/PUT /settings/:namespace). */
export const settingsApi = {
  get: <N extends SettingsNamespace>(namespace: N): Promise<SettingsResponse<N>> => authorizedRequest(`/settings/${namespace}`),
  save: <N extends SettingsNamespace>(namespace: N, body: SettingsUpdateRequest<N>): Promise<SettingsResponse<N>> => authorizedRequest(`/settings/${namespace}`, { method: 'PUT', body }),
};

export const settingsKeys = {
  namespace: (namespace: SettingsNamespace) => ['settings', namespace] as const,
};
