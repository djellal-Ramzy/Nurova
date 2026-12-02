import type { AddWatchlistRequest, RiskOverrideView, RiskRuleView, SetRiskOverrideRequest, UpdateRiskRuleRequest, WatchlistEntryView } from '@nuvora/contracts';
import { authorizedRequest } from '@/features/auth/session/session-store';

/** Client for apps/api/src/modules/risk (risk administration). */
export const riskApi = {
  rules: (): Promise<RiskRuleView[]> => authorizedRequest('/risk/rules'),
  updateRule: (key: string, body: UpdateRiskRuleRequest): Promise<RiskRuleView> => authorizedRequest(`/risk/rules/${encodeURIComponent(key)}`, { method: 'PATCH', body }),
  watchlist: (activeOnly: boolean): Promise<WatchlistEntryView[]> => authorizedRequest('/risk/watchlist', { query: { active: activeOnly ? 'true' : undefined } }),
  addToWatchlist: (body: AddWatchlistRequest): Promise<WatchlistEntryView> => authorizedRequest('/risk/watchlist', { method: 'POST', body }),
  lift: (id: string, reason: string): Promise<WatchlistEntryView> => authorizedRequest(`/risk/watchlist/${encodeURIComponent(id)}/lift`, { method: 'POST', body: { reason } }),
  overrides: (): Promise<RiskOverrideView[]> => authorizedRequest('/risk/overrides'),
  setOverride: (body: SetRiskOverrideRequest): Promise<RiskOverrideView | null> => authorizedRequest('/risk/overrides', { method: 'PUT', body }),
};

export const riskKeys = {
  all: ['risk-admin'] as const,
  rules: ['risk-admin', 'rules'] as const,
  watchlist: (activeOnly: boolean) => ['risk-admin', 'watchlist', activeOnly] as const,
  overrides: ['risk-admin', 'overrides'] as const,
};
