import { describe, expect, it } from 'vitest';
import { paramsFromPeriod, periodFromParams, queryOf, storeToday } from './period';

const TODAY = '2026-11-30';

describe('analytics period', () => {
  it('30 days is the default and leaves the URL clean', () => {
    expect(periodFromParams(new URLSearchParams())).toEqual({ kind: '30d' });
    expect(paramsFromPeriod({ kind: '30d' }).toString()).toBe('');
    expect(queryOf({ kind: '30d' }, TODAY)).toEqual({ from: '2026-11-01', to: TODAY });
  });

  it('presets: today, 7 days, this month', () => {
    expect(queryOf({ kind: 'today' }, TODAY)).toEqual({ from: TODAY, to: TODAY });
    expect(queryOf({ kind: '7d' }, TODAY)).toEqual({ from: '2026-11-24', to: TODAY });
    expect(queryOf({ kind: 'month' }, TODAY)).toEqual({ from: '2026-11-01', to: TODAY });
    expect(periodFromParams(new URLSearchParams('period=7d'))).toEqual({ kind: '7d' });
  });

  it('custom range round trip', () => {
    const custom = { kind: 'custom', from: '2026-10-01', to: '2026-10-15' } as const;
    expect(periodFromParams(paramsFromPeriod(custom))).toEqual(custom);
    expect(queryOf(custom, TODAY)).toEqual({ from: '2026-10-01', to: '2026-10-15' });
  });

  it('an invalid or reversed custom range falls back to 30 days', () => {
    expect(periodFromParams(new URLSearchParams('from=2026-10-15&to=2026-10-01'))).toEqual({ kind: '30d' });
    expect(periodFromParams(new URLSearchParams('from=yesterday&to=2026-10-01'))).toEqual({ kind: '30d' });
    expect(periodFromParams(new URLSearchParams('period=decade'))).toEqual({ kind: '30d' });
  });

  it("today is the store's date (Algiers), not the browser's", () => {
    expect(storeToday(new Date('2026-11-30T23:30:00Z'))).toBe('2026-12-01');
  });
});
