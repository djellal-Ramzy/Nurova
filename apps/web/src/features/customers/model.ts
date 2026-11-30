import { CUSTOMER_SEGMENTS, CUSTOMER_SORTS, type CustomerListQuery, type CustomerSegment, type CustomerSort } from '@nuvora/contracts';

/** `?customer=<id>` opens one customer, like `?order=<id>` on the orders screen. */
export const CUSTOMER_PARAM = 'customer';
const MAX_QUERY_LENGTH = 100;

export type CustomerListState = { q: string; segment: CustomerSegment | ''; wilayaId: number | null; sort: CustomerSort; page: number };

export const DEFAULT_CUSTOMER_LIST: CustomerListState = { q: '', segment: '', wilayaId: null, sort: 'last_order', page: 1 };

const oneOf = <T extends string>(values: readonly T[], value: string | null): T | null => (value && (values as readonly string[]).includes(value) ? (value as T) : null);

const positiveInt = (value: string | null): number | null => {
  const number = Number(value);
  return value !== null && Number.isInteger(number) && number >= 1 ? number : null;
};

/** Reads the list from the URL; anything unknown or malformed falls back to its default. */
export const listStateFromParams = (params: Pick<URLSearchParams, 'get'>): CustomerListState => ({
  q: (params.get('q') ?? '').slice(0, MAX_QUERY_LENGTH),
  segment: oneOf(CUSTOMER_SEGMENTS, params.get('segment')) ?? '',
  wilayaId: positiveInt(params.get('wilaya')),
  sort: oneOf(CUSTOMER_SORTS, params.get('sort')) ?? DEFAULT_CUSTOMER_LIST.sort,
  page: positiveInt(params.get('page')) ?? 1,
});

/** The URL for a list state: defaults are left out, so a plain list has a plain URL. */
export const paramsFromListState = (state: CustomerListState): URLSearchParams => {
  const entries: [string, string][] = [
    ['q', state.q.trim() ? state.q : ''],
    ['segment', state.segment],
    ['wilaya', state.wilayaId === null ? '' : String(state.wilayaId)],
    ['sort', state.sort === DEFAULT_CUSTOMER_LIST.sort ? '' : state.sort],
    ['page', state.page > 1 ? String(state.page) : ''],
  ];
  return new URLSearchParams(entries.filter(([, value]) => value !== ''));
};

/** GET /customers parameters for a list state. */
export const queryOfList = (state: CustomerListState): CustomerListQuery => {
  const q = state.q.trim();
  return {
    ...(q ? { q } : {}),
    ...(state.segment ? { segment: state.segment } : {}),
    ...(state.wilayaId === null ? {} : { wilayaId: state.wilayaId }),
    sort: state.sort,
    page: state.page,
  };
};

/** Badge order: what changes how staff treat the customer comes first. */
const SEGMENT_ORDER: readonly CustomerSegment[] = ['vip', 'at_risk', 'never_delivered', 'returning', 'new'];

export const sortSegments = (segments: readonly CustomerSegment[]): CustomerSegment[] => SEGMENT_ORDER.filter((segment) => segments.includes(segment));

// Whitespace inside a phone number. Matches the spaces in "+213 555 12 34 56"; the digits and "+" are kept.
// https://regex101.com/?flavor=javascript&regex=%5Cs%2B&testString=%2B213%20555%2012%2034%2056
const SPACES = /\s+/g;

export const telHref = (phone: string): string => `tel:${phone.replace(SPACES, '')}`;
