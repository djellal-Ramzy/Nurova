import { ORDER_ACTIONS, ORDER_STATUSES, type OrderAction, type OrderStatus, type PermissionKey } from '@nuvora/contracts';
import { allowedActions, canPerform, carrierPath, findRule, TRANSITIONS, type TransitionActor } from './transitions.js';

const ALL_STAFF: TransitionActor = {
  type: 'staff',
  permissions: new Set<PermissionKey>(['orders.confirm', 'orders.cancel', 'orders.write', 'shipping.manage']),
};
const ACTORS: Record<'staff' | 'customer' | 'system' | 'carrier', TransitionActor> = {
  staff: ALL_STAFF,
  customer: { type: 'customer' },
  system: { type: 'system' },
  carrier: { type: 'carrier' },
};

/**
 * Spec §6 written out by hand: "from:action:actor" for every allowed move.
 * Anything else must be refused.
 */
const EXPECTED_ALLOWED = new Set([
  // T2 confirm
  'awaiting_confirmation:confirm:staff',
  'awaiting_confirmation:confirm:customer',
  'awaiting_confirmation:confirm:system',
  // T3 cancel before confirmation
  'awaiting_confirmation:cancel:staff',
  'awaiting_confirmation:cancel:customer',
  'awaiting_confirmation:cancel:system',
  // T4
  'confirmed:start_preparing:staff',
  // T5
  'confirmed:mark_ready_to_ship:staff',
  'confirmed:mark_ready_to_ship:system',
  'preparing:mark_ready_to_ship:staff',
  'preparing:mark_ready_to_ship:system',
  // T6 cancel after confirmation, before a shipment (customer only from confirmed)
  'confirmed:cancel:staff',
  'confirmed:cancel:customer',
  'preparing:cancel:staff',
  // T7 cancel a created shipment
  'ready_to_ship:cancel:staff',
  'ready_to_ship:cancel:system',
  // T8 handover
  'ready_to_ship:mark_shipped:staff',
  'ready_to_ship:mark_shipped:carrier',
  // T9 / T12
  'shipped:mark_out_for_delivery:staff',
  'shipped:mark_out_for_delivery:carrier',
  'failed_delivery:mark_out_for_delivery:staff',
  'failed_delivery:mark_out_for_delivery:carrier',
  // T10
  'shipped:mark_delivered:staff',
  'shipped:mark_delivered:carrier',
  'out_for_delivery:mark_delivered:staff',
  'out_for_delivery:mark_delivered:carrier',
  'failed_delivery:mark_delivered:staff',
  'failed_delivery:mark_delivered:carrier',
  // T11
  'out_for_delivery:mark_delivery_failed:staff',
  'out_for_delivery:mark_delivery_failed:carrier',
  // T13
  'shipped:start_return:staff',
  'shipped:start_return:carrier',
  'out_for_delivery:start_return:staff',
  'out_for_delivery:start_return:carrier',
  'failed_delivery:start_return:staff',
  'failed_delivery:start_return:carrier',
  // T14 / T15 (reception and inspection are staff work)
  'returning:mark_returned:staff',
  'delivered:mark_returned:staff',
]);

const allowed = (from: OrderStatus, action: OrderAction, actor: TransitionActor): boolean => {
  const rule = findRule(action, from);
  return rule !== null && canPerform(rule, from, actor);
};

describe('order transitions', () => {
  it('match the specification exactly, for every status, action and actor', () => {
    const actual = ORDER_STATUSES.flatMap((from) =>
      ORDER_ACTIONS.flatMap((action) =>
        Object.entries(ACTORS)
          .filter(([, actor]) => allowed(from, action, actor))
          .map(([name]) => `${from}:${action}:${name}`),
      ),
    );
    expect(new Set(actual)).toEqual(EXPECTED_ALLOWED);
  });

  it('never have two rules for the same action and status', () => {
    const pairs = TRANSITIONS.flatMap((rule) => rule.from.map((from) => `${rule.action}:${from}`));
    expect(new Set(pairs).size).toBe(pairs.length);
  });

  it('cancelled and returned are terminal', () => {
    expect(TRANSITIONS.some((rule) => rule.from.includes('cancelled') || rule.from.includes('returned'))).toBe(false);
  });

  it('staff need the permission of the rule', () => {
    const confirmOnly: TransitionActor = { type: 'staff', permissions: new Set<PermissionKey>(['orders.confirm']) };
    expect(allowed('awaiting_confirmation', 'confirm', confirmOnly)).toBe(true);
    expect(allowed('awaiting_confirmation', 'cancel', confirmOnly)).toBe(false);
    const cancelOnly: TransitionActor = { type: 'staff', permissions: new Set<PermissionKey>(['orders.cancel']) };
    // Cancelling a created shipment also needs shipping.manage.
    expect(allowed('confirmed', 'cancel', cancelOnly)).toBe(true);
    expect(allowed('ready_to_ship', 'cancel', cancelOnly)).toBe(false);
  });

  it('allowedActions lists only what this actor may do now', () => {
    expect(allowedActions('awaiting_confirmation', ACTORS.customer)).toEqual(['confirm', 'cancel']);
    expect(allowedActions('preparing', ACTORS.customer)).toEqual([]);
    expect(allowedActions('confirmed', { type: 'staff', permissions: new Set<PermissionKey>() })).toEqual([]);
    expect(allowedActions('cancelled', ALL_STAFF)).toEqual([]);
  });

  it('carrier events that skip states replay the missing forward steps, in order', () => {
    expect(carrierPath('ready_to_ship', 'mark_delivered')).toEqual(['mark_shipped', 'mark_delivered']);
    expect(carrierPath('ready_to_ship', 'mark_delivery_failed')).toEqual(['mark_shipped', 'mark_out_for_delivery', 'mark_delivery_failed']);
    expect(carrierPath('shipped', 'mark_delivered')).toEqual(['mark_delivered']);
    expect(carrierPath('ready_to_ship', 'start_return')).toEqual(['mark_shipped', 'start_return']);
  });

  it('carrier events never move an order backwards or out of a final status', () => {
    expect(carrierPath('delivered', 'mark_shipped')).toBeNull();
    expect(carrierPath('out_for_delivery', 'mark_shipped')).toBeNull();
    expect(carrierPath('cancelled', 'mark_delivered')).toBeNull();
    expect(carrierPath('awaiting_confirmation', 'mark_delivered')).toBeNull();
  });
});
