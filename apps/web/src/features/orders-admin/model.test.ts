import { ORDER_ACTIONS, type AdminOrderDetail } from '@nuvora/contracts';
import { describe, expect, it } from 'vitest';
import { ApiError } from '@/services/api/api-error';
import { actionButtons, DEFAULT_LIST_STATE, ORDERS_PAGE_SIZE, discountRemovalOf, editDraftOf, editRequestOf, isFiltered, isStaleOrder, needsComment, paramsFromState, queryOf, stateFromParams, type OrderListState } from './model';

const CONFLICT = 409;
const BAD_REQUEST = 400;
const PAGE_THREE = 3;
const VERSION = 4;
const TWO = 2;
const WILAYA_ID = 16;
const COMMUNE_ID = 1601;

const order = (overrides: Partial<AdminOrderDetail> = {}): AdminOrderDetail =>
  ({
    version: VERSION,
    confirmationStatus: 'awaiting',
    holdReason: null,
    customer: { id: 'c', fullName: 'Amina Benali', phone: '+213555123456', phoneAlt: null, email: null, totalOrders: 1, deliveredOrders: 0, refusedOrders: 0 },
    delivery: { mode: 'home', wilayaId: WILAYA_ID, wilayaName: 'Alger', communeId: COMMUNE_ID, communeName: 'Alger Centre', addressLine: 'Rue A', stopDeskName: null, providerName: null },
    items: [{ id: 'i1', variantId: 'v1', productTitle: 'Shirt', variantTitle: null, sku: 'S', quantity: 1, unitPrice: '2500.00', lineTotal: '2500.00', weightGrams: null, weightIsDefault: true }],
    ...overrides,
  }) as AdminOrderDetail;

describe('filters round-trip URL', () => {
  it('every filter survives state → URL → state', () => {
    const state: OrderListState = { tab: 'held', q: '0555 12 34 56', riskLevel: 'high', deliveryMode: 'stop_desk', from: '2026-11-01', to: '2026-11-29', sort: 'oldest', page: PAGE_THREE };
    expect(stateFromParams(new URLSearchParams(paramsFromState(state).toString()))).toEqual(state);
  });

  it('defaults stay out of the URL', () => {
    expect(paramsFromState(DEFAULT_LIST_STATE).toString()).toBe('');
    expect(isFiltered(DEFAULT_LIST_STATE)).toBe(false);
    expect(isFiltered({ ...DEFAULT_LIST_STATE, tab: 'held' })).toBe(false);
    expect(isFiltered({ ...DEFAULT_LIST_STATE, riskLevel: 'low' })).toBe(true);
  });

  it('unknown or malformed values fall back to defaults', () => {
    const state = stateFromParams(new URLSearchParams('tab=nope&risk=extreme&mode=drone&from=29/11/2026&sort=random&page=-2'));
    expect(state).toEqual(DEFAULT_LIST_STATE);
  });

  it('the API query leaves unset filters out', () => {
    expect(queryOf({ ...DEFAULT_LIST_STATE, q: '  karim ' })).toEqual({ tab: 'all', sort: 'newest', page: 1, pageSize: ORDERS_PAGE_SIZE, q: 'karim' });
  });
});

describe('only allowedActions rendered', () => {
  it('one button per allowed action, in the server order, none other', () => {
    expect(actionButtons(['confirm', 'cancel']).map((button) => button.action)).toEqual(['confirm', 'cancel']);
    expect(actionButtons([])).toEqual([]);
  });

  it('cancel and return ask for a reason; confirm of a held order asks for a comment', () => {
    const buttons = actionButtons([...ORDER_ACTIONS]);
    expect(buttons.find((button) => button.action === 'cancel')).toMatchObject({ kind: 'reason_cancel', destructive: true });
    expect(buttons.find((button) => button.action === 'start_return')).toMatchObject({ kind: 'reason_return' });
    expect(needsComment(order(), 'confirm')).toBe(false);
    expect(needsComment(order({ confirmationStatus: 'manual_review', holdReason: 'high_risk' }), 'confirm')).toBe(true);
  });
});

describe('stale_order prompt', () => {
  it('a 409 stale_order asks to reload; other errors do not', () => {
    expect(isStaleOrder(new ApiError({ status: CONFLICT, messages: [], code: null, violations: [] }, undefined))).toBe(false);
    const stale = new ApiError({ status: CONFLICT, messages: [], code: null, violations: [], extras: { code: 'stale_order' } });
    expect(isStaleOrder(stale)).toBe(true);
    expect(isStaleOrder(new ApiError({ status: BAD_REQUEST, messages: [], code: null, violations: [], extras: { code: 'invalid_order' } }))).toBe(false);
    expect(isStaleOrder(new Error('network'))).toBe(false);
  });
});

describe('edit request', () => {
  it('sends only what changed, with the version read', () => {
    const current = order();
    expect(editRequestOf(current, editDraftOf(current))).toEqual({ expectedVersion: VERSION });
    const draft = { ...editDraftOf(current), phone: '0661 11 22 33', quantities: { v1: TWO } };
    expect(editRequestOf(current, draft)).toEqual({ expectedVersion: VERSION, customer: { phone: '0661 11 22 33' }, items: [{ variantId: 'v1', quantity: TWO }] });
  });

  it('an address change keeps the commune', () => {
    const current = order();
    expect(editRequestOf(current, { ...editDraftOf(current), addressLine: 'Rue B' }).destination).toEqual({ wilayaId: WILAYA_ID, communeId: COMMUNE_ID, addressLine: 'Rue B' });
  });
});

describe('discount removal on edit', () => {
  const CONFLICT_STATUS = 409;
  it('reads the new total from a discount_removal conflict, nothing from other errors', () => {
    const removal = new ApiError({ status: CONFLICT_STATUS, messages: [], code: null, violations: [], extras: { code: 'discount_removal', discountRemoved: true, totals: { subtotal: '1500.00', discountTotal: '0.00', shippingFee: '600.00', total: '2100.00' } } });
    expect(discountRemovalOf(removal)).toEqual({ total: '2100.00' });
    expect(discountRemovalOf(new ApiError({ status: CONFLICT_STATUS, messages: [], code: null, violations: [], extras: { code: 'stale_order' } }))).toBeNull();
    expect(discountRemovalOf(new Error('network'))).toBeNull();
  });
});
