import {
  DELIVERY_MODES,
  ORDER_LIST_SORTS,
  ORDER_LIST_TABS,
  RISK_LEVELS,
  type AdminOrderDetail,
  type DeliveryMode,
  type EditOrderRequest,
  type OrderAction,
  type OrderListQuery,
  type OrderListSort,
  type OrderListTab,
  type RiskLevel,
} from '@nuvora/contracts';
import { ApiError } from '@/services/api/api-error';

export const ORDERS_PAGE_SIZE = 25;
/** `?order=<id>` opens an order on the list page (a query parameter, not a route segment, like products). */
export const ORDER_PARAM = 'order';

/** The list screen's state, as it lives in the URL. Empty strings mean "no filter". */
export type OrderListState = {
  tab: OrderListTab;
  q: string;
  riskLevel: RiskLevel | '';
  deliveryMode: DeliveryMode | '';
  from: string;
  to: string;
  sort: OrderListSort;
  page: number;
};

export const DEFAULT_LIST_STATE: OrderListState = { tab: 'all', q: '', riskLevel: '', deliveryMode: '', from: '', to: '', sort: 'newest', page: 1 };

// A calendar date as the date inputs give it. Matches "2026-11-29"; rejects "29/11/2026", "2026-1-9".
// https://regex101.com/?flavor=javascript&regex=%5E%5Cd%7B4%7D-%5Cd%7B2%7D-%5Cd%7B2%7D%24&testString=2026-11-29%0A29%2F11%2F2026
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_QUERY_LENGTH = 80;

const oneOf = <T extends string>(values: readonly T[], value: string | null, fallback: T | ''): T | '' => (value && (values as readonly string[]).includes(value) ? (value as T) : fallback);
const dateOf = (value: string | null): string => (value && DATE.test(value) ? value : '');
const pageOf = (value: string | null): number => {
  const page = Number(value);
  return Number.isInteger(page) && page >= 1 ? page : 1;
};

/** Reads the list state from the URL; anything unknown or malformed falls back to its default. */
export const stateFromParams = (params: Pick<URLSearchParams, 'get'>): OrderListState => ({
  tab: oneOf(ORDER_LIST_TABS, params.get('tab'), 'all') || 'all',
  q: (params.get('q') ?? '').slice(0, MAX_QUERY_LENGTH),
  riskLevel: oneOf(RISK_LEVELS, params.get('risk'), ''),
  deliveryMode: oneOf(DELIVERY_MODES, params.get('mode'), ''),
  from: dateOf(params.get('from')),
  to: dateOf(params.get('to')),
  sort: oneOf(ORDER_LIST_SORTS, params.get('sort'), 'newest') || 'newest',
  page: pageOf(params.get('page')),
});

/** The URL for a list state: defaults are left out, so a plain list has a plain URL. */
export const paramsFromState = (state: OrderListState): URLSearchParams => {
  const entries: [string, string][] = [
    ['tab', state.tab === DEFAULT_LIST_STATE.tab ? '' : state.tab],
    ['q', state.q.trim()],
    ['risk', state.riskLevel],
    ['mode', state.deliveryMode],
    ['from', state.from],
    ['to', state.to],
    ['sort', state.sort === DEFAULT_LIST_STATE.sort ? '' : state.sort],
    ['page', state.page > 1 ? String(state.page) : ''],
  ];
  return new URLSearchParams(entries.filter(([, value]) => value !== ''));
};

/** GET /orders parameters for a list state. */
export const queryOf = (state: OrderListState): OrderListQuery => ({
  tab: state.tab,
  sort: state.sort,
  page: state.page,
  pageSize: ORDERS_PAGE_SIZE,
  ...(state.q.trim() ? { q: state.q.trim() } : {}),
  ...(state.riskLevel ? { riskLevel: state.riskLevel } : {}),
  ...(state.deliveryMode ? { deliveryMode: state.deliveryMode } : {}),
  ...(state.from ? { from: state.from } : {}),
  ...(state.to ? { to: state.to } : {}),
});

/** Filters for the export: the list's, without paging and sorting. */
export const exportFiltersOf = (state: OrderListState): Omit<OrderListQuery, 'page' | 'pageSize' | 'sort'> => {
  const query = queryOf(state);
  return Object.fromEntries(Object.entries(query).filter(([key]) => !['page', 'pageSize', 'sort'].includes(key))) as Omit<OrderListQuery, 'page' | 'pageSize' | 'sort'>;
};

export const isFiltered = (state: OrderListState): boolean => paramsFromState({ ...state, tab: 'all', page: 1 }).toString() !== '';

export type ActionKind = 'reason_cancel' | 'reason_return' | 'confirm' | 'plain';

/** What an action asks for before it is sent. */
const ACTION_KIND: Readonly<Record<OrderAction, ActionKind>> = {
  confirm: 'confirm',
  cancel: 'reason_cancel',
  start_return: 'reason_return',
  start_preparing: 'plain',
  mark_ready_to_ship: 'plain',
  mark_shipped: 'plain',
  mark_out_for_delivery: 'plain',
  mark_delivered: 'plain',
  mark_delivery_failed: 'plain',
  mark_returned: 'plain',
};

const DESTRUCTIVE: ReadonlySet<OrderAction> = new Set(['cancel', 'start_return', 'mark_delivery_failed']);

export type ActionButton = { action: OrderAction; kind: ActionKind; destructive: boolean };

/** One button per action the server allows the caller now, in the server's order; nothing else is offered. */
export const actionButtons = (allowed: readonly OrderAction[]): ActionButton[] =>
  allowed.map((action) => ({ action, kind: ACTION_KIND[action], destructive: DESTRUCTIVE.has(action) }));

/** Confirming a held order needs a comment (the API refuses it otherwise). */
export const needsComment = (order: Pick<AdminOrderDetail, 'confirmationStatus' | 'holdReason'>, action: OrderAction): boolean =>
  action === 'confirm' && (order.confirmationStatus === 'manual_review' || order.holdReason !== null);

/** The business code of an API error (`code` in its body), whether or not the web knows it. */
export const errorCodeOf = (error: unknown): string | null => {
  if (!(error instanceof ApiError)) return null;
  const code = error.extras.code;
  return typeof code === 'string' ? code : null;
};

/** The order changed since it was read: the screen asks to reload instead of retrying blindly. */
export const isStaleOrder = (error: unknown): boolean => errorCodeOf(error) === 'stale_order';

/** The edit would drop the order discount (its minimum is no longer reached): the new total to show before staff confirm. */
export const discountRemovalOf = (error: unknown): { total: string } | null => {
  if (!(error instanceof ApiError) || errorCodeOf(error) !== 'discount_removal') return null;
  const totals = error.extras.totals;
  const total = typeof totals === 'object' && totals !== null && 'total' in totals ? totals.total : null;
  return typeof total === 'string' ? { total } : null;
};

/** The edit form's state. */
export type EditDraft = { fullName: string; phone: string; phoneAlt: string; addressLine: string; quantities: Record<string, number>; reprice: boolean };

export const editDraftOf = (order: AdminOrderDetail): EditDraft => ({
  fullName: order.customer.fullName,
  phone: order.customer.phone,
  phoneAlt: order.customer.phoneAlt ?? '',
  addressLine: order.delivery.addressLine ?? '',
  quantities: Object.fromEntries(order.items.flatMap((item) => (item.variantId ? [[item.variantId, item.quantity]] : []))),
  reprice: false,
});

/** Only what changed is sent; lines are sent whole when any quantity changed or a line was removed. */
export const editRequestOf = (order: AdminOrderDetail, draft: EditDraft): EditOrderRequest => {
  const before = editDraftOf(order);
  const customer = {
    ...(draft.fullName.trim() !== before.fullName ? { fullName: draft.fullName.trim() } : {}),
    ...(draft.phone.trim() !== before.phone ? { phone: draft.phone.trim() } : {}),
    ...(draft.phoneAlt.trim() !== before.phoneAlt ? { phoneAlt: draft.phoneAlt.trim() || null } : {}),
  };
  const addressChanged = draft.addressLine.trim() !== before.addressLine;
  const lines = Object.entries(draft.quantities).filter(([, quantity]) => quantity > 0);
  const linesChanged = lines.length !== Object.keys(before.quantities).length || lines.some(([variantId, quantity]) => before.quantities[variantId] !== quantity);
  return {
    expectedVersion: order.version,
    ...(Object.keys(customer).length > 0 ? { customer } : {}),
    ...(addressChanged && order.delivery.communeId !== null
      ? { destination: { wilayaId: order.delivery.wilayaId, communeId: order.delivery.communeId, addressLine: draft.addressLine.trim() || null } }
      : {}),
    ...(linesChanged ? { items: lines.map(([variantId, quantity]) => ({ variantId, quantity })) } : {}),
    ...(draft.reprice ? { reprice: true } : {}),
  };
};

/** Saves a CSV string as a file in the browser. */
export const downloadCsv = (csv: string, filename: string): void => {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
};
