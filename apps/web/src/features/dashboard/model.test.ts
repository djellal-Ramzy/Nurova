import type { PipelineCounts } from '@nuvora/contracts';
import { describe, expect, it } from 'vitest';
import { attentionItems, pipelineStages, trendPoints } from './model';

/** The API fixture's numbers (apps/api/test/analytics.e2e-spec.ts). */
const PLACED = 10;
const AWAITING = 2;
const CONFIRMED = 5;
const CANCELLED_AT_CALL = 3;
const SHIPPED = 4;
const IN_TRANSIT = 1;
const DELIVERED = 2;
const REFUSED = 1;
const FIXTURE: PipelineCounts = {
  placed: PLACED,
  awaitingConfirmation: AWAITING,
  confirmed: CONFIRMED,
  cancelledAtConfirmation: CANCELLED_AT_CALL,
  shipped: SHIPPED,
  inTransit: IN_TRANSIT,
  delivered: DELIVERED,
  refusedOrReturned: REFUSED,
};
const EMPTY: PipelineCounts = { placed: 0, awaitingConfirmation: 0, confirmed: 0, cancelledAtConfirmation: 0, shipped: 0, inTransit: 0, delivered: 0, refusedOrReturned: 0 };

describe('pipelineStages', () => {
  it('four stages in order, each a share of placed and a conversion from the step before', () => {
    const stages = pipelineStages(FIXTURE);
    expect(stages.map((stage) => stage.key)).toEqual(['placed', 'confirmed', 'shipped', 'delivered']);
    expect(stages.map((stage) => stage.count)).toEqual([PLACED, CONFIRMED, SHIPPED, DELIVERED]);
    expect(stages.map((stage) => stage.share)).toEqual([1, CONFIRMED / PLACED, SHIPPED / PLACED, DELIVERED / PLACED]);
    expect(stages.map((stage) => stage.conversion)).toEqual([null, CONFIRMED / PLACED, SHIPPED / CONFIRMED, DELIVERED / SHIPPED]);
  });

  it('leaks hang under confirmed and delivered; pending counts under confirmed and delivered', () => {
    const [placed, confirmed, shipped, delivered] = pipelineStages(FIXTURE);
    expect(placed?.leak).toBeNull();
    expect(confirmed?.leak).toEqual({ key: 'cancelledAtConfirmation', count: CANCELLED_AT_CALL });
    expect(shipped?.leak).toBeNull();
    expect(delivered?.leak).toEqual({ key: 'refusedOrReturned', count: REFUSED });
    expect(confirmed?.pending).toEqual({ key: 'awaitingConfirmation', count: AWAITING });
    expect(delivered?.pending).toEqual({ key: 'inTransit', count: IN_TRANSIT });
    expect([placed?.pending, shipped?.pending]).toEqual([null, null]);
  });

  it('nothing placed: every share is 0 and no conversion', () => {
    const stages = pipelineStages(EMPTY);
    expect(stages.every((stage) => stage.share === 0 && stage.conversion === null)).toBe(true);
  });
});

describe('attentionItems', () => {
  it('only the keys the API sent, in ATTENTION_KEYS order, zero counts kept', () => {
    const items = attentionItems({ lowStock: 0, callbacksDue: CANCELLED_AT_CALL, awaitingConfirmation: AWAITING });
    expect(items.map((item) => item.key)).toEqual(['awaitingConfirmation', 'callbacksDue', 'lowStock']);
    expect(items.map((item) => item.count)).toEqual([AWAITING, CANCELLED_AT_CALL, 0]);
    expect(items[0]?.href).toBe('/call-queue');
    expect(items[1]?.href).toBe('/orders?tab=callbacks');
  });

  it('nothing allowed: no items', () => {
    expect(attentionItems({})).toEqual([]);
  });
});

describe('trendPoints', () => {
  const DAILY = [
    { date: '2026-11-01', deliveredMoney: '1500.00', deliveredOrders: 1 },
    { date: '2026-11-02', deliveredMoney: '0.00', deliveredOrders: 0 },
  ];

  it('money as numbers, oldest first in left-to-right languages', () => {
    expect(trendPoints(DAILY, 'ltr').map((point) => [point.date, point.money])).toEqual([['2026-11-01', Number('1500')], ['2026-11-02', 0]]);
  });

  it('reversed in right-to-left languages so time runs in reading direction', () => {
    expect(trendPoints(DAILY, 'rtl').map((point) => point.date)).toEqual(['2026-11-02', '2026-11-01']);
  });
});
