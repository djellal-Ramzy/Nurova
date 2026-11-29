import type { ConfirmationQueueItem } from '@nuvora/contracts';
import { describe, expect, it } from 'vitest';
import { callbackPreset, callProblem, callRequestOf, EMPTY_DRAFT, MAX_CALL_SECONDS, outcomeForCode, queueReducer, toLocalInput } from './model';

/** 29 November 2026, 09:30 local time. */
const NOW = new Date('2026-11-29T09:30:00').getTime();
const ONE_MINUTE_MS = 60_000;
const NINETY_SECONDS_MS = 90_000;
const NINETY = 90;
const TEN = 10;
const NOT_HELD = { held: false };
const HELD = { held: true };

const item = { orderId: 'o1', orderNumber: 'NV-2026-000001' } as ConfirmationQueueItem;

describe('callback requires time', () => {
  it('a callback without a time, or in the past, cannot be saved', () => {
    expect(callProblem({ ...EMPTY_DRAFT, outcome: 'callback' }, NOT_HELD, NOW)).toBe('callback_time_required');
    expect(callProblem({ ...EMPTY_DRAFT, outcome: 'callback', callbackAt: toLocalInput(new Date(NOW - ONE_MINUTE_MS)) }, NOT_HELD, NOW)).toBe('callback_in_past');
    expect(callProblem({ ...EMPTY_DRAFT, outcome: 'callback', callbackAt: callbackPreset('in_one_hour', NOW) }, NOT_HELD, NOW)).toBeNull();
  });

  it('the request carries the callback time as ISO', () => {
    const callbackAt = callbackPreset('tomorrow_morning', NOW);
    const request = callRequestOf({ ...EMPTY_DRAFT, outcome: 'callback', callbackAt }, NOW, NOW);
    expect(new Date(request.callbackAt ?? '').getHours()).toBe(TEN);
    expect(new Date(request.callbackAt ?? '').getDate()).toBe(new Date(NOW).getDate() + 1);
  });

  it('other outcomes have their own requirements', () => {
    expect(callProblem(EMPTY_DRAFT, NOT_HELD, NOW)).toBe('choose_outcome');
    expect(callProblem({ ...EMPTY_DRAFT, outcome: 'cancelled' }, NOT_HELD, NOW)).toBe('cancel_reason_required');
    expect(callProblem({ ...EMPTY_DRAFT, outcome: 'confirmed' }, HELD, NOW)).toBe('note_required_held');
    expect(callProblem({ ...EMPTY_DRAFT, outcome: 'confirmed', note: 'Verified address' }, HELD, NOW)).toBeNull();
    expect(callProblem({ ...EMPTY_DRAFT, outcome: 'no_answer' }, NOT_HELD, NOW)).toBeNull();
  });

  it('only the fields of the outcome are sent; duration from when the order was taken', () => {
    const request = callRequestOf({ outcome: 'no_answer', callbackAt: '2026-12-01T10:00', cancelReason: 'fraud', note: '  ' }, NOW, NOW + NINETY_SECONDS_MS);
    expect(request).toEqual({ outcome: 'no_answer', durationSec: NINETY });
    expect(callRequestOf({ ...EMPTY_DRAFT, outcome: 'no_answer' }, 0, NOW).durationSec).toBe(MAX_CALL_SECONDS);
  });
});

describe('next loads after submit', () => {
  it('a recorded call goes straight to loading the next order, which then shows', () => {
    const calling = queueReducer({ kind: 'loading' }, { type: 'claimed', item, at: NOW });
    expect(calling).toEqual({ kind: 'calling', item, startedAt: NOW });
    const loading = queueReducer(calling, { type: 'call_recorded' });
    expect(loading).toEqual({ kind: 'loading' });
    expect(queueReducer(loading, { type: 'claimed', item: undefined, at: NOW })).toEqual({ kind: 'empty' });
  });

  it('releasing stops; a lost lock fetches again', () => {
    const calling = queueReducer({ kind: 'idle' }, { type: 'claimed', item, at: NOW });
    expect(queueReducer(calling, { type: 'released' })).toEqual({ kind: 'idle' });
    expect(queueReducer(calling, { type: 'lost' })).toEqual({ kind: 'loading' });
  });
});

describe('shortcuts', () => {
  it('number keys by physical position, top row and keypad', () => {
    expect(outcomeForCode('Digit1')).toBe('confirmed');
    expect(outcomeForCode('Numpad4')).toBe('callback');
    expect(outcomeForCode('KeyA')).toBeNull();
    expect(outcomeForCode('Digit9')).toBeNull();
  });
});
