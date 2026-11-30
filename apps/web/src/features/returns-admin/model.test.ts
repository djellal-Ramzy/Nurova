import type { ReturnView } from '@nuvora/contracts';
import { describe, expect, it } from 'vitest';
import { approvalSummary, canTakeStep, clampQuantity, customerReturnRequestOf, EMPTY_CUSTOMER_RETURN, inspectionDraftOf, inspectionRequestOf, nextStep, parcelReturnRequestOf } from './model';

const TWO = 2;
const THREE = 3;

const view = (conditions: (ReturnView['items'][number]['condition'])[]): ReturnView => ({
  id: 'r1',
  orderId: 'o1',
  orderNumber: 'NV-1',
  orderStatus: 'returned',
  kind: 'refusal',
  status: 'inspected',
  reason: 'refused',
  note: null,
  createdAt: '2026-11-30T10:00:00.000Z',
  receivedAt: null,
  inspectedAt: null,
  approvedAt: null,
  approvedByName: null,
  items: conditions.map((condition, index) => ({ id: `l${index}`, orderItemId: `i${index}`, variantId: `v${index}`, sku: `S${index}`, title: 'Shirt', quantity: index + 1, condition, disposition: null })),
});

describe('returns model', () => {
  it('one next step per status, approval only for inventory.adjust', () => {
    expect(nextStep('announced')).toBe('receive');
    expect(nextStep('received')).toBe('inspect');
    expect(nextStep('inspected')).toBe('approve');
    expect(nextStep('restocked')).toBeNull();
    expect(canTakeStep('approve', { write: true, approve: false })).toBe(false);
    expect(canTakeStep('inspect', { write: true, approve: false })).toBe(true);
  });

  it('inspection is sent only when every line has a condition', () => {
    const draft = inspectionDraftOf(view([null, 'damaged']));
    expect(inspectionRequestOf(draft)).toBeNull();
    expect(inspectionRequestOf({ ...draft, l0: 'sellable' })).toEqual({ items: [{ id: 'l0', condition: 'sellable' }, { id: 'l1', condition: 'damaged' }] });
  });

  it('approval summary counts units per outcome', () => {
    expect(approvalSummary(view(['sellable', 'damaged', 'missing']))).toEqual({ restock: 1, damaged: TWO, writeOff: THREE });
  });

  it('customer return needs a reason and a unit; quantities stay within what can be returned', () => {
    expect(customerReturnRequestOf({ ...EMPTY_CUSTOMER_RETURN, quantities: { i1: 1 } })).toBeNull();
    expect(customerReturnRequestOf({ ...EMPTY_CUSTOMER_RETURN, reason: 'damaged', quantities: { i1: 0 } })).toBeNull();
    expect(customerReturnRequestOf({ reason: 'damaged', quantities: { i1: TWO, i2: 0 }, note: ' torn ' })).toEqual({ reason: 'damaged', items: [{ orderItemId: 'i1', quantity: TWO }], note: 'torn' });
    expect(clampQuantity(THREE, { returnableQty: TWO })).toBe(TWO);
    expect(clampQuantity(-1, { returnableQty: TWO })).toBe(0);
    expect(clampQuantity(Number.NaN, { returnableQty: TWO })).toBe(0);
  });

  it('a parcel return sends only a note, when there is one', () => {
    expect(parcelReturnRequestOf({ note: '  ' })).toEqual({});
    expect(parcelReturnRequestOf({ note: ' box torn ' })).toEqual({ note: 'box torn' });
  });
});
