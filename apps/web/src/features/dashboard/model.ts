import { ATTENTION_KEYS, type AttentionCounts, type AttentionKey, type DashboardOverview, type PipelineCounts } from '@nuvora/contracts';
import type { Direction } from '@/i18n/config';

export type StageKey = 'placed' | 'confirmed' | 'shipped' | 'delivered';
export type LeakKey = 'cancelledAtConfirmation' | 'refusedOrReturned';
export type PendingKey = 'awaitingConfirmation' | 'inTransit';

export type PipelineStage = {
  key: StageKey;
  count: number;
  /** Count ÷ placed: the bar's length (0 when nothing was placed). */
  share: number;
  /** Count ÷ the step before; null for the first stage or when the step before is 0. */
  conversion: number | null;
  /** Orders lost on the way into this stage (shown in red). */
  leak: { key: LeakKey; count: number } | null;
  /** Orders still on the way into this stage (shown muted, not a loss). */
  pending: { key: PendingKey; count: number } | null;
};

type StageShape = { key: StageKey; leak: LeakKey | null; pending: PendingKey | null };

/** Leaks and pending counts hang under the stage the orders failed or wait to reach (spec §8.1). */
const SHAPE: readonly StageShape[] = [
  { key: 'placed', leak: null, pending: null },
  { key: 'confirmed', leak: 'cancelledAtConfirmation', pending: 'awaitingConfirmation' },
  { key: 'shipped', leak: null, pending: null },
  { key: 'delivered', leak: 'refusedOrReturned', pending: 'inTransit' },
];

const ratio = (part: number, whole: number): number | null => (whole === 0 ? null : part / whole);

/** The COD pipeline of orders placed in a period: placed → confirmed → shipped → delivered. */
export const pipelineStages = (pipeline: PipelineCounts): PipelineStage[] =>
  SHAPE.map((shape, index) => {
    const count = pipeline[shape.key];
    const before = index === 0 ? null : pipeline[SHAPE[index - 1]?.key ?? shape.key];
    return {
      key: shape.key,
      count,
      share: ratio(count, pipeline.placed) ?? 0,
      conversion: before === null ? null : ratio(count, before),
      leak: shape.leak ? { key: shape.leak, count: pipeline[shape.leak] } : null,
      pending: shape.pending ? { key: shape.pending, count: pipeline[shape.pending] } : null,
    };
  });

/** Admin paths (without the locale) of the screen that handles each item. */
const ATTENTION_HREF: Readonly<Record<AttentionKey, string>> = {
  awaitingConfirmation: '/call-queue',
  callbacksDue: '/orders?tab=callbacks',
  heldForReview: '/orders?tab=held',
  unknownShipments: '/orders',
  returnsToProcess: '/returns',
  lowStock: '/products',
};

export type AttentionItem = { key: AttentionKey; count: number; href: string };

/** The items the viewer may act on (the API leaves the others out), in a fixed order. */
export const attentionItems = (counts: AttentionCounts): AttentionItem[] =>
  ATTENTION_KEYS.flatMap((key) => {
    const count = counts[key];
    return count === undefined ? [] : [{ key, count, href: ATTENTION_HREF[key] }];
  });

export type TrendPoint = { date: string; money: number; orders: number };

/** Chart rows; reversed in right-to-left languages so time runs in reading direction. */
export const trendPoints = (daily: DashboardOverview['daily'], direction: Direction): TrendPoint[] => {
  const points = daily.map((day) => ({ date: day.date, money: Number(day.deliveredMoney), orders: day.deliveredOrders }));
  return direction === 'rtl' ? points.toReversed() : points;
};
