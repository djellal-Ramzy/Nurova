import { describe, expect, it } from 'vitest';
import { DEFAULT_CUSTOMER_LIST, listStateFromParams, paramsFromListState, queryOfList, sortSegments, telHref } from './model';

const ALGER = 16;
const PAGE_THREE = 3;

describe('customer list state in the URL', () => {
  it('round trip: what is written is read back', () => {
    const state = { q: '0555 12', segment: 'vip' as const, wilayaId: ALGER, sort: 'delivered_money' as const, page: PAGE_THREE };
    expect(listStateFromParams(paramsFromListState(state))).toEqual(state);
  });

  it('defaults leave a plain URL; unknown values fall back', () => {
    expect(paramsFromListState(DEFAULT_CUSTOMER_LIST).toString()).toBe('');
    expect(listStateFromParams(new URLSearchParams('segment=gold&sort=name&page=-2&wilaya=abc'))).toEqual(DEFAULT_CUSTOMER_LIST);
  });

  it('the API query leaves unset filters out', () => {
    expect(queryOfList(DEFAULT_CUSTOMER_LIST)).toEqual({ sort: 'last_order', page: 1 });
    expect(queryOfList({ ...DEFAULT_CUSTOMER_LIST, q: '  ali ', wilayaId: ALGER })).toEqual({ q: 'ali', wilayaId: ALGER, sort: 'last_order', page: 1 });
  });
});

describe('sortSegments', () => {
  it('the badge that matters most comes first', () => {
    expect(sortSegments(['returning', 'never_delivered', 'vip', 'at_risk', 'new'])).toEqual(['vip', 'at_risk', 'never_delivered', 'returning', 'new']);
  });
});

describe('telHref', () => {
  it('a tel: link from the E.164 phone, spaces removed', () => {
    expect(telHref('+213555123456')).toBe('tel:+213555123456');
    expect(telHref('+213 555 12 34 56')).toBe('tel:+213555123456');
  });
});
