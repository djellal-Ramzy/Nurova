import { WATCHLIST_MAX_DAYS, type RiskRuleView } from '@nuvora/contracts';
import { describe, expect, it } from 'vitest';
import { EMPTY_WATCHLIST, ruleDraftOf, ruleProblems, ruleRequestOf, watchlistProblems, watchlistRequestOf } from './model';

const WEIGHT = 10;
const NEW_WEIGHT = 45;
const MIN_LENGTH = 10;
const NEW_MIN_LENGTH = 20;
const THIRTY = 30;

const rule: RiskRuleView = {
  key: 'weak_address',
  name: 'Short address',
  description: null,
  weight: WEIGHT,
  params: { minLength: MIN_LENGTH },
  defaultParams: { minLength: MIN_LENGTH },
  defaultWeight: WEIGHT,
  isActive: true,
  version: 1,
  updatedAt: '2026-11-29T00:00:00.000Z',
};

describe('watchlist form: reason and expiry ≤180 days', () => {
  it('needs a phone, a reason and 1 to 180 days', () => {
    expect(watchlistProblems(EMPTY_WATCHLIST)).toEqual(['phone', 'reason']);
    const valid = { ...EMPTY_WATCHLIST, phone: '0555 12 34 56', reason: 'Refused twice' };
    expect(watchlistProblems(valid)).toEqual([]);
    expect(watchlistProblems({ ...valid, days: String(WATCHLIST_MAX_DAYS + 1) })).toEqual(['days']);
    expect(watchlistProblems({ ...valid, days: '0' })).toEqual(['days']);
    expect(watchlistProblems({ ...valid, days: '7.5' })).toEqual(['days']);
    expect(watchlistProblems({ ...valid, reason: '  a ' })).toEqual(['reason']);
    expect(watchlistProblems({ ...valid, phone: '+213 555 12 34 56' })).toEqual([]);
    expect(watchlistProblems({ ...valid, phone: '0555' })).toEqual(['phone']);
  });

  it('sends trimmed values and days as a number', () => {
    expect(watchlistRequestOf({ phone: ' 0555123456 ', reason: ' Refused twice ', severity: 'block_cod', days: '30' })).toEqual({ phone: '0555123456', reason: 'Refused twice', severity: 'block_cod', days: THIRTY });
  });
});

describe('rule form', () => {
  it('sends only what changed', () => {
    expect(ruleRequestOf(rule, ruleDraftOf(rule))).toBeNull();
    expect(ruleRequestOf(rule, { ...ruleDraftOf(rule), weight: String(NEW_WEIGHT) })).toEqual({ weight: NEW_WEIGHT });
    expect(ruleRequestOf(rule, { weight: String(WEIGHT), isActive: false, params: { minLength: String(NEW_MIN_LENGTH) } })).toEqual({ isActive: false, params: { minLength: NEW_MIN_LENGTH } });
  });

  it('weight within ±100, settings from 0', () => {
    expect(ruleProblems(ruleDraftOf(rule))).toEqual({ weight: false, params: [] });
    expect(ruleProblems({ ...ruleDraftOf(rule), weight: '-30' }).weight).toBe(false);
    expect(ruleProblems({ ...ruleDraftOf(rule), weight: '150' }).weight).toBe(true);
    expect(ruleProblems({ ...ruleDraftOf(rule), weight: '4.5' }).weight).toBe(true);
    expect(ruleProblems({ ...ruleDraftOf(rule), params: { minLength: '-1' } }).params).toEqual(['minLength']);
  });
});
