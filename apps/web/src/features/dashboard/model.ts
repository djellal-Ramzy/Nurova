import type { PipelineCounts } from '@nuvora/contracts';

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
