import type { CampaignDetail, CampaignListItem, CouponView, DiscountDetail, DiscountListItem, DiscountOrderRow, DiscountsPage, DiscountStatus, MediaSignature } from '@nuvora/contracts';
import type { CouponInput, CouponUpdate, DiscountMethod } from '@nuvora/validation';
import { authorizedRequest } from '@/features/auth/session/session-store';
import type { CampaignRequest } from './campaign-form';
import type { DiscountRequest } from './discount-form';

export type DiscountKind = 'basket' | 'campaign';
export type DiscountListQuery = { kind: DiscountKind; status?: DiscountStatus; method?: DiscountMethod; q?: string; page?: number };

const path = (id: string): string => `/discounts/${encodeURIComponent(id)}`;

/** Client for apps/api/src/modules/discounts (discounts-admin.controller). */
export const discountsApi = {
  list: (query: DiscountListQuery): Promise<DiscountsPage<DiscountListItem | CampaignListItem>> => authorizedRequest('/discounts', { query }),
  detail: (id: string): Promise<DiscountDetail | CampaignDetail> => authorizedRequest(path(id)),
  create: (body: DiscountRequest): Promise<DiscountDetail> => authorizedRequest('/discounts', { method: 'POST', body }),
  update: (id: string, body: DiscountRequest): Promise<DiscountDetail> => authorizedRequest(path(id), { method: 'PATCH', body }),
  createCampaign: (body: CampaignRequest): Promise<CampaignDetail> => authorizedRequest('/discounts', { method: 'POST', body }),
  updateCampaign: (id: string, body: CampaignRequest): Promise<CampaignDetail> => authorizedRequest(path(id), { method: 'PATCH', body }),
  signBanner: (): Promise<MediaSignature> => authorizedRequest('/discounts/media/signatures', { method: 'POST' }),
  setBanner: (id: string, publicId: string): Promise<CampaignDetail> => authorizedRequest(`${path(id)}/banner`, { method: 'PUT', body: { publicId } }),
  clearBanner: (id: string): Promise<CampaignDetail> => authorizedRequest(`${path(id)}/banner`, { method: 'DELETE' }),
  remove: (id: string): Promise<void> => authorizedRequest(path(id), { method: 'DELETE' }),
  addCode: (id: string, body: CouponInput): Promise<CouponView> => authorizedRequest(`${path(id)}/codes`, { method: 'POST', body }),
  updateCode: (id: string, codeId: string, body: CouponUpdate): Promise<CouponView> => authorizedRequest(`${path(id)}/codes/${encodeURIComponent(codeId)}`, { method: 'PATCH', body }),
  orders: (id: string, page: number): Promise<DiscountsPage<DiscountOrderRow>> => authorizedRequest(`${path(id)}/orders`, { query: { page } }),
};

export const discountsKeys = {
  all: ['discounts'] as const,
  list: (query: DiscountListQuery) => ['discounts', 'list', query] as const,
  detail: (id: string) => ['discounts', 'detail', id] as const,
  orders: (id: string, page: number) => ['discounts', 'orders', id, page] as const,
};
