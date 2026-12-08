import { DISCOUNT_STATUSES, type DiscountStatus } from '@nuvora/contracts';
import { DISCOUNT_METHODS, type DiscountMethod } from '@nuvora/validation';
import type { DiscountKind, DiscountListQuery } from './api';

/** The list's filters live in the URL, so a view can be shared and survives a reload. */
export type DiscountListState = { tab: DiscountKind; q: string; status: DiscountStatus | ''; method: DiscountMethod | ''; page: number };

export const DEFAULT_DISCOUNT_LIST: DiscountListState = { tab: 'basket', q: '', status: '', method: '', page: 1 };

const oneOf = <T extends string>(allowed: readonly T[], raw: string | null): T | '' => allowed.find((value) => value === raw) ?? '';

export const listStateFromParams = (params: Pick<URLSearchParams, 'get'>): DiscountListState => {
  const page = Number(params.get('page'));
  return {
    tab: params.get('tab') === 'campaign' ? 'campaign' : 'basket',
    q: params.get('q') ?? '',
    status: oneOf(DISCOUNT_STATUSES, params.get('status')),
    method: oneOf(DISCOUNT_METHODS, params.get('method')),
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
};

/** Only what differs from the defaults, so a plain list keeps a plain address. */
export const paramsFromListState = (state: DiscountListState): URLSearchParams =>
  new URLSearchParams(
    Object.entries({ ...state, page: String(state.page) }).filter(([key, value]) => value !== '' && value !== String(DEFAULT_DISCOUNT_LIST[key as keyof DiscountListState])),
  );

export const queryOfList = (state: DiscountListState): DiscountListQuery => ({
  kind: state.tab,
  ...(state.q.trim() ? { q: state.q.trim() } : {}),
  ...(state.status ? { status: state.status } : {}),
  ...(state.method && state.tab === 'basket' ? { method: state.method } : {}),
  ...(state.page > 1 ? { page: state.page } : {}),
});
