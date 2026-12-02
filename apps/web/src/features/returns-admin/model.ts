import type { AdminOrderItem, CreateReturnRequest, CustomerReturnReason, InspectReturnRequest, ReturnCondition, ReturnStatus, ReturnView } from '@nuvora/contracts';

/** The one thing staff do next with a return, if the caller may do it. */
export type ReturnStep = 'receive' | 'inspect' | 'approve';

export const nextStep = (status: ReturnStatus): ReturnStep | null => {
  if (status === 'announced' || status === 'in_transit') return 'receive';
  if (status === 'received') return 'inspect';
  if (status === 'inspected') return 'approve';
  return null;
};

/** Receiving and inspecting need orders.write; approving needs inventory.adjust. */
export const canTakeStep = (step: ReturnStep, permissions: { write: boolean; approve: boolean }): boolean => (step === 'approve' ? permissions.approve : permissions.write);

/** Inspection can be corrected until approval. */
export const isInspectable = (status: ReturnStatus): boolean => status === 'received' || status === 'inspected';

export type InspectionDraft = Readonly<Record<string, ReturnCondition | ''>>;

export const inspectionDraftOf = (view: ReturnView): InspectionDraft => Object.fromEntries(view.items.map((item) => [item.id, item.condition ?? '']));

/** Null until every line has a condition. */
export const inspectionRequestOf = (draft: InspectionDraft): InspectReturnRequest | null => {
  const entries = Object.entries(draft);
  if (entries.length === 0 || entries.some(([, condition]) => condition === '')) return null;
  return { items: entries.map(([id, condition]) => ({ id, condition: condition as ReturnCondition })) };
};

/** Units per outcome at approval. */
export const approvalSummary = (view: ReturnView): { restock: number; damaged: number; writeOff: number } =>
  view.items.reduce(
    (sum, item) => ({
      restock: sum.restock + (item.condition === 'sellable' ? item.quantity : 0),
      damaged: sum.damaged + (item.condition === 'damaged' ? item.quantity : 0),
      writeOff: sum.writeOff + (item.condition === 'missing' ? item.quantity : 0),
    }),
    { restock: 0, damaged: 0, writeOff: 0 },
  );

export type CustomerReturnDraft = { reason: CustomerReturnReason | ''; quantities: Readonly<Record<string, number>>; note: string };

export const EMPTY_CUSTOMER_RETURN: CustomerReturnDraft = { reason: '', quantities: {}, note: '' };

/** A quantity kept between 0 and what the line can still return. */
export const clampQuantity = (value: number, item: Pick<AdminOrderItem, 'returnableQty'>): number => (Number.isFinite(value) ? Math.min(Math.max(0, Math.trunc(value)), item.returnableQty) : 0);

/** A parcel coming back brings every shipped line: only a note to send. */
export const parcelReturnRequestOf = (draft: Pick<CustomerReturnDraft, 'note'>): CreateReturnRequest => {
  const note = draft.note.trim();
  return note ? { note } : {};
};

/** Null until a reason and at least one unit are chosen. */
export const customerReturnRequestOf = (draft: CustomerReturnDraft): CreateReturnRequest | null => {
  const items = Object.entries(draft.quantities)
    .filter(([, quantity]) => quantity > 0)
    .map(([orderItemId, quantity]) => ({ orderItemId, quantity }));
  if (!draft.reason || items.length === 0) return null;
  const note = draft.note.trim();
  return { reason: draft.reason, items, ...(note ? { note } : {}) };
};
