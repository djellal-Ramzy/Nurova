import type {
  CommuneOption,
  CreateShippingConnectionRequest,
  CreateShippingMappingRequest,
  CreateShippingRateRequest,
  CreateShippingRuleRequest,
  MappingStatus,
  RotateShippingCredentialsRequest,
  SettingsResponse,
  SettingsUpdateRequest,
  ShippingConnectionView,
  ShippingImportKind,
  ShippingImportRequest,
  ShippingImportResult,
  ShippingMappingsPage,
  ShippingMappingView,
  ShippingProviderItem,
  ShippingRateView,
  ShippingRuleView,
  SyncRunsResponse,
  UpdateShippingConnectionRequest,
  UpdateShippingMappingRequest,
  UpdateShippingRateRequest,
  UpdateShippingRuleRequest,
  WilayaOption,
} from '@nuvora/contracts';
import { authorizedRequest } from '@/features/auth/session/session-store';
import { httpRequest } from '@/services/api/http';

const connection = (id: string): string => `/shipping/connections/${encodeURIComponent(id)}`;

/** Client for apps/api/src/modules/shipping (Settings → Shipping Providers). */
export const shippingApi = {
  providers: (): Promise<ShippingProviderItem[]> => authorizedRequest('/shipping/providers'),
  connections: (): Promise<ShippingConnectionView[]> => authorizedRequest('/shipping/connections'),
  connect: (body: CreateShippingConnectionRequest): Promise<ShippingConnectionView> => authorizedRequest('/shipping/connections', { method: 'POST', body }),
  update: (id: string, body: UpdateShippingConnectionRequest): Promise<ShippingConnectionView> => authorizedRequest(connection(id), { method: 'PATCH', body }),
  test: (id: string): Promise<ShippingConnectionView> => authorizedRequest(`${connection(id)}/test`, { method: 'POST' }),
  rotate: (id: string, body: RotateShippingCredentialsRequest): Promise<ShippingConnectionView> => authorizedRequest(`${connection(id)}/rotate-credentials`, { method: 'POST', body }),
  makeDefault: (id: string): Promise<ShippingConnectionView> => authorizedRequest(`${connection(id)}/default`, { method: 'POST' }),
  disconnect: (id: string): Promise<ShippingConnectionView> => authorizedRequest(`${connection(id)}/disconnect`, { method: 'POST' }),

  mappings: (id: string, status: MappingStatus | null): Promise<ShippingMappingsPage> => authorizedRequest(`${connection(id)}/mappings${status ? `?status=${status}` : ''}`),
  addCoverage: (id: string, body: CreateShippingMappingRequest): Promise<ShippingMappingView> => authorizedRequest(`${connection(id)}/mappings`, { method: 'POST', body }),
  decide: (mappingId: string, body: UpdateShippingMappingRequest): Promise<ShippingMappingView> =>
    authorizedRequest(`/shipping/mappings/${encodeURIComponent(mappingId)}`, { method: 'PATCH', body }),
  syncLocations: (id: string): Promise<{ runId: string }> => authorizedRequest(`${connection(id)}/sync-locations`, { method: 'POST' }),

  rates: (id: string): Promise<ShippingRateView[]> => authorizedRequest(`${connection(id)}/rates`),
  addRate: (id: string, body: CreateShippingRateRequest): Promise<ShippingRateView> => authorizedRequest(`${connection(id)}/rates`, { method: 'POST', body }),
  updateRate: (rateId: string, body: UpdateShippingRateRequest): Promise<ShippingRateView> => authorizedRequest(`/shipping/rates/${encodeURIComponent(rateId)}`, { method: 'PATCH', body }),
  syncRates: (id: string): Promise<{ runId: string }> => authorizedRequest(`${connection(id)}/sync-rates`, { method: 'POST' }),

  importFile: (id: string, body: ShippingImportRequest): Promise<ShippingImportResult> => authorizedRequest(`${connection(id)}/imports`, { method: 'POST', body }),
  template: (kind: ShippingImportKind): Promise<string> => authorizedRequest(`/shipping/imports/templates/${kind}`),
  syncRuns: (id: string): Promise<SyncRunsResponse> => authorizedRequest(`${connection(id)}/sync-runs`),

  rules: (): Promise<ShippingRuleView[]> => authorizedRequest('/shipping/rules'),
  addRule: (body: CreateShippingRuleRequest): Promise<ShippingRuleView> => authorizedRequest('/shipping/rules', { method: 'POST', body }),
  updateRule: (ruleId: string, body: UpdateShippingRuleRequest): Promise<ShippingRuleView> => authorizedRequest(`/shipping/rules/${encodeURIComponent(ruleId)}`, { method: 'PATCH', body }),

  storeOptions: (): Promise<SettingsResponse<'shipping'>> => authorizedRequest('/settings/shipping'),
  saveStoreOptions: (body: SettingsUpdateRequest<'shipping'>): Promise<SettingsResponse<'shipping'>> => authorizedRequest('/settings/shipping', { method: 'PUT', body }),

  wilayas: (): Promise<WilayaOption[]> => httpRequest('/geo/wilayas'),
  communes: (wilayaId: number): Promise<CommuneOption[]> => httpRequest(`/geo/wilayas/${wilayaId}/communes`),
};

export const shippingKeys = {
  providers: ['shipping', 'providers'] as const,
  connections: ['shipping', 'connections'] as const,
  mappings: (id: string, status: MappingStatus | null) => ['shipping', 'mappings', id, status ?? 'all'] as const,
  rates: (id: string) => ['shipping', 'rates', id] as const,
  syncRuns: (id: string) => ['shipping', 'sync-runs', id] as const,
  rules: ['shipping', 'rules'] as const,
  storeOptions: ['settings', 'shipping'] as const,
  wilayas: ['geo', 'wilayas'] as const,
  communes: (wilayaId: number) => ['geo', 'communes', wilayaId] as const,
};
