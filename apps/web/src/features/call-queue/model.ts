import type { CallOutcome, CancelReason, ConfirmationQueueItem, RecordCallRequest } from '@nuvora/contracts';

const MS_PER_SECOND = 1000;
const MS_PER_HOUR = 3_600_000;
/** The API refuses longer calls. */
export const MAX_CALL_SECONDS = 7_200;
const MORNING_HOUR = 10;
const PAD = 2;

/** One number key per outcome, read by physical key (`Digit1`…), so it works on Arabic and French keyboards alike. */
export const OUTCOME_KEYS: readonly { key: string; outcome: CallOutcome }[] = [
  { key: '1', outcome: 'confirmed' },
  { key: '2', outcome: 'confirmed_modified' },
  { key: '3', outcome: 'no_answer' },
  { key: '4', outcome: 'callback' },
  { key: '5', outcome: 'invalid_phone' },
  { key: '6', outcome: 'cancelled' },
  { key: '7', outcome: 'suspicious' },
];

// The key-position prefix of a digit key code. Matches "Digit" in "Digit3", "Numpad" in "Numpad3"; leaves "KeyA" whole.
// https://regex101.com/?flavor=javascript&regex=%5E(Digit%7CNumpad)&testString=Digit3%0ANumpad3%0AKeyA
const KEY_PREFIX = /^(Digit|Numpad)/;

/** The outcome bound to a keyboard event's `code` ("Digit3", "Numpad3"), or null. */
export const outcomeForCode = (code: string): CallOutcome | null => {
  const digit = code.replace(KEY_PREFIX, '');
  return OUTCOME_KEYS.find((entry) => entry.key === digit)?.outcome ?? null;
};

/** What the agent fills in during the call. `callbackAt` is a datetime-local value ("2026-11-29T15:30"), in local time. */
export type CallDraft = { outcome: CallOutcome | null; callbackAt: string; cancelReason: CancelReason | ''; note: string };

export const EMPTY_DRAFT: CallDraft = { outcome: null, callbackAt: '', cancelReason: '', note: '' };

export type CallProblem = 'choose_outcome' | 'callback_time_required' | 'callback_in_past' | 'cancel_reason_required' | 'note_required_held';

/** Why the call cannot be saved yet, or null. Mirrors the API's rules, plus a callback must be in the future. */
export const callProblem = (draft: CallDraft, item: Pick<ConfirmationQueueItem, 'held'>, now: number): CallProblem | null => {
  if (!draft.outcome) return 'choose_outcome';
  if (draft.outcome === 'callback') {
    if (!draft.callbackAt) return 'callback_time_required';
    const at = new Date(draft.callbackAt).getTime();
    if (!Number.isFinite(at) || at <= now) return 'callback_in_past';
  }
  if (draft.outcome === 'cancelled' && !draft.cancelReason) return 'cancel_reason_required';
  const confirming = draft.outcome === 'confirmed' || draft.outcome === 'confirmed_modified';
  if (confirming && item.held && !draft.note.trim()) return 'note_required_held';
  return null;
};

/** The request for a valid draft; the call lasted from when the order was taken until now. */
export const callRequestOf = (draft: CallDraft, startedAt: number, now: number): RecordCallRequest => {
  if (!draft.outcome) throw new Error('No outcome chosen');
  const durationSec = Math.min(MAX_CALL_SECONDS, Math.max(0, Math.round((now - startedAt) / MS_PER_SECOND)));
  return {
    outcome: draft.outcome,
    durationSec,
    ...(draft.outcome === 'callback' ? { callbackAt: new Date(draft.callbackAt).toISOString() } : {}),
    ...(draft.outcome === 'cancelled' && draft.cancelReason ? { cancelReason: draft.cancelReason } : {}),
    ...(draft.note.trim() ? { note: draft.note.trim() } : {}),
  };
};

const pad = (value: number): string => String(value).padStart(PAD, '0');

/** A Date as a datetime-local value in the browser's time zone. */
export const toLocalInput = (date: Date): string =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;

export type CallbackPreset = 'in_one_hour' | 'tomorrow_morning';

export const callbackPreset = (preset: CallbackPreset, now: number): string => {
  if (preset === 'in_one_hour') return toLocalInput(new Date(now + MS_PER_HOUR));
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(MORNING_HOUR, 0, 0, 0);
  return toLocalInput(tomorrow);
};

/** What the screen shows: nothing taken yet, loading the next order, an order on the phone, or an empty queue. */
export type QueuePhase = { kind: 'idle' } | { kind: 'loading' } | { kind: 'calling'; item: ConfirmationQueueItem; startedAt: number } | { kind: 'empty' };

export type QueueEvent =
  | { type: 'take' }
  | { type: 'claimed'; item: ConfirmationQueueItem | undefined; at: number }
  | { type: 'call_recorded' }
  | { type: 'released' }
  | { type: 'lost' };

/** The queue flow: a recorded call loads the next order at once; releasing stops; a lost lock fetches again. */
export const queueReducer = (phase: QueuePhase, event: QueueEvent): QueuePhase => {
  if (event.type === 'take' || event.type === 'call_recorded' || event.type === 'lost') return { kind: 'loading' };
  if (event.type === 'released') return { kind: 'idle' };
  return event.item ? { kind: 'calling', item: event.item, startedAt: event.at } : { kind: 'empty' };
};
