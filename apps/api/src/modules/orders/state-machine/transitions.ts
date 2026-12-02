import type { OrderAction, OrderActorType, OrderStatus, PermissionKey } from '@nuvora/contracts';

/** Who asks for a change; staff carry their permissions. */
export type TransitionActor =
  | { type: 'staff'; permissions: ReadonlySet<PermissionKey> }
  | { type: 'customer' }
  | { type: 'system' }
  | { type: 'carrier' };

/** What a rule demands of one kind of actor. */
type ActorRule = {
  /** Staff only: every one of these permissions. */
  readonly permissions?: readonly PermissionKey[];
  /** Restricts this actor to some of the rule's `from` statuses. */
  readonly onlyFrom?: readonly OrderStatus[];
};

/** Checks that need data beyond the order row; run by OrderTransitionService. */
export type TransitionGuard = 'review_hold' | 'live_shipment' | 'no_live_shipment' | 'shipment_cancelled';

/** Changes made in the same transaction as the status change. */
export type TransitionEffect =
  | 'confirm'
  | 'cancel'
  | 'release_stock'
  | 'void_payment'
  | 'ship'
  | 'commit_stock'
  | 'deliver'
  | 'collect_payment'
  | 'fail_payment'
  | 'record_return'
  | 'returned';

/** Customer messages / marketing events (sent by the notification tasks, C4 and later). */
export type OrderEvent = 'order.confirmed' | 'order.cancelled' | 'shipment.shipped' | 'shipment.out_for_delivery' | 'order.delivered' | 'shipment.failed' | 'order.returned';

export type TransitionRule = {
  /** Row of the spec's state table (§6). */
  readonly id: string;
  readonly action: OrderAction;
  readonly from: readonly OrderStatus[];
  readonly to: OrderStatus;
  readonly actors: Readonly<Partial<Record<OrderActorType, ActorRule>>>;
  /** A reason code is required (and validated against this list's kind). */
  readonly reason?: 'cancel' | 'return';
  readonly guards: readonly TransitionGuard[];
  readonly effects: readonly TransitionEffect[];
  readonly event?: OrderEvent;
};

const ANY: ActorRule = {};
const CANCEL_EFFECTS: readonly TransitionEffect[] = ['cancel', 'release_stock', 'void_payment'];

/**
 * The order state machine (spec §6). T1 — creation — belongs to
 * OrderCreationService and is not an action here. Stock: reserved at
 * creation, kept at confirmation, committed at handover to the carrier (T8),
 * released by any cancellation before handover; returns restock only after
 * inspection and approval (returns module), never on a status change.
 */
export const TRANSITIONS: readonly TransitionRule[] = [
  {
    id: 'T2',
    action: 'confirm',
    from: ['awaiting_confirmation'],
    to: 'confirmed',
    actors: { staff: { permissions: ['orders.confirm'] }, customer: ANY, system: ANY },
    guards: ['review_hold'],
    effects: ['confirm'],
    event: 'order.confirmed',
  },
  {
    id: 'T3',
    action: 'cancel',
    from: ['awaiting_confirmation'],
    to: 'cancelled',
    actors: { staff: { permissions: ['orders.cancel'] }, customer: ANY, system: ANY },
    reason: 'cancel',
    guards: [],
    effects: CANCEL_EFFECTS,
    event: 'order.cancelled',
  },
  {
    id: 'T4',
    action: 'start_preparing',
    from: ['confirmed'],
    to: 'preparing',
    actors: { staff: { permissions: ['orders.write'] } },
    guards: [],
    effects: [],
  },
  {
    id: 'T5',
    action: 'mark_ready_to_ship',
    from: ['confirmed', 'preparing'],
    to: 'ready_to_ship',
    actors: { staff: { permissions: ['shipping.manage'] }, system: ANY },
    guards: ['live_shipment'],
    effects: [],
  },
  {
    id: 'T6',
    action: 'cancel',
    from: ['confirmed', 'preparing'],
    to: 'cancelled',
    actors: { staff: { permissions: ['orders.cancel'] }, customer: { onlyFrom: ['confirmed'] } },
    reason: 'cancel',
    guards: ['no_live_shipment'],
    effects: CANCEL_EFFECTS,
    event: 'order.cancelled',
  },
  {
    id: 'T7',
    action: 'cancel',
    from: ['ready_to_ship'],
    to: 'cancelled',
    actors: { staff: { permissions: ['orders.cancel', 'shipping.manage'] }, system: ANY },
    reason: 'cancel',
    guards: ['shipment_cancelled'],
    effects: CANCEL_EFFECTS,
    event: 'order.cancelled',
  },
  {
    id: 'T8',
    action: 'mark_shipped',
    from: ['ready_to_ship'],
    to: 'shipped',
    actors: { carrier: ANY, staff: { permissions: ['shipping.manage'] } },
    guards: [],
    effects: ['ship', 'commit_stock'],
    event: 'shipment.shipped',
  },
  {
    id: 'T9',
    action: 'mark_out_for_delivery',
    from: ['shipped'],
    to: 'out_for_delivery',
    actors: { carrier: ANY, staff: { permissions: ['shipping.manage'] } },
    guards: [],
    effects: [],
    event: 'shipment.out_for_delivery',
  },
  {
    id: 'T10',
    action: 'mark_delivered',
    from: ['shipped', 'out_for_delivery', 'failed_delivery'],
    to: 'delivered',
    actors: { carrier: ANY, staff: { permissions: ['orders.write'] } },
    guards: [],
    effects: ['deliver', 'collect_payment'],
    event: 'order.delivered',
  },
  {
    id: 'T11',
    action: 'mark_delivery_failed',
    from: ['out_for_delivery'],
    to: 'failed_delivery',
    actors: { carrier: ANY, staff: { permissions: ['shipping.manage'] } },
    guards: [],
    effects: [],
    event: 'shipment.failed',
  },
  {
    id: 'T12',
    action: 'mark_out_for_delivery',
    from: ['failed_delivery'],
    to: 'out_for_delivery',
    actors: { carrier: ANY, staff: { permissions: ['shipping.manage'] } },
    guards: [],
    effects: [],
  },
  {
    id: 'T13',
    action: 'start_return',
    from: ['shipped', 'out_for_delivery', 'failed_delivery'],
    to: 'returning',
    actors: { carrier: ANY, staff: { permissions: ['shipping.manage'] } },
    reason: 'return',
    guards: [],
    effects: ['fail_payment', 'record_return'],
  },
  {
    id: 'T14',
    action: 'mark_returned',
    from: ['returning'],
    to: 'returned',
    actors: { staff: { permissions: ['orders.write'] } },
    guards: [],
    effects: ['returned'],
  },
  {
    id: 'T15',
    action: 'mark_returned',
    from: ['delivered'],
    to: 'returned',
    actors: { staff: { permissions: ['orders.write'] } },
    guards: [],
    effects: ['returned'],
    event: 'order.returned',
  },
];

export const findRule = (action: OrderAction, from: OrderStatus): TransitionRule | null =>
  TRANSITIONS.find((rule) => rule.action === action && rule.from.includes(from)) ?? null;

/** Whether this actor may apply this rule from this status (data guards aside). */
export const canPerform = (rule: TransitionRule, from: OrderStatus, actor: TransitionActor): boolean => {
  const actorRule = rule.actors[actor.type];
  if (!actorRule || !rule.from.includes(from)) return false;
  if (actorRule.onlyFrom && !actorRule.onlyFrom.includes(from)) return false;
  const permissions = actorRule.permissions ?? [];
  return actor.type !== 'staff' || permissions.every((permission) => actor.permissions.has(permission));
};

/** The actions this actor may ask for now, in table order (for the UI; the server re-checks). */
export const allowedActions = (status: OrderStatus, actor: TransitionActor): OrderAction[] => [
  ...new Set(TRANSITIONS.filter((rule) => canPerform(rule, status, actor)).map((rule) => rule.action)),
];

const CARRIER: TransitionActor = { type: 'carrier' };

type PathNode = { status: OrderStatus; path: readonly OrderAction[] };

/**
 * The shortest chain of carrier moves from `from` that ends with `action`
 * (e.g. "delivered" reported while still ready to ship → shipped, then
 * delivered), or null when the event is late, duplicated or backwards. Each
 * status is visited once, so the failed ↔ out-for-delivery loop ends.
 */
export const carrierPath = (from: OrderStatus, action: OrderAction): OrderAction[] | null => {
  const carrierRules = TRANSITIONS.filter((rule) => rule.actors.carrier);
  const search = (frontier: readonly PathNode[], visited: ReadonlySet<OrderStatus>): OrderAction[] | null => {
    if (frontier.length === 0) return null;
    const steps = frontier.flatMap((node) =>
      carrierRules.filter((rule) => canPerform(rule, node.status, CARRIER)).map((rule) => ({ rule, path: [...node.path, rule.action] })),
    );
    const found = steps.find((step) => step.rule.action === action);
    if (found) return found.path;
    const next = steps.filter((step) => !visited.has(step.rule.to)).map((step) => ({ status: step.rule.to, path: step.path }));
    return search(next, new Set([...visited, ...next.map((node) => node.status)]));
  };
  return search([{ status: from, path: [] }], new Set([from]));
};
