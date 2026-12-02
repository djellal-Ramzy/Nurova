import { BadRequestException } from '@nestjs/common';
import { resolvePeriod } from './period.js';

/** 23:30 UTC on 30 November is 00:30 on 1 December in Algiers (UTC+1). */
const LATE_EVENING_UTC = new Date('2026-11-30T23:30:00Z');
const NOON_UTC = new Date('2026-11-30T12:00:00Z');
const THIRTY = 30;
const THREE_SIXTY_SIX = 366;
const TEN_DAYS = 10;
const SIX_DAYS = 6;

const codeOf = (run: () => unknown): string | undefined => {
  try {
    run();
    return undefined;
  } catch (error: unknown) {
    return error instanceof BadRequestException ? (error.getResponse() as { code?: string }).code : 'other';
  }
};

describe('resolvePeriod', () => {
  it('defaults to the last 30 Algiers days ending today', () => {
    const resolved = resolvePeriod({}, LATE_EVENING_UTC);
    expect(resolved.period).toEqual({ from: '2026-11-02', to: '2026-12-01', days: THIRTY });
    expect(resolved.range.from.toISOString()).toBe('2026-11-01T23:00:00.000Z');
    expect(resolved.range.toExclusive.toISOString()).toBe('2026-12-01T23:00:00.000Z');
  });

  it('previous period has the same length and ends the day before', () => {
    const resolved = resolvePeriod({ from: '2026-11-21', to: '2026-11-30' }, NOON_UTC);
    expect(resolved.previous).toEqual({ from: '2026-11-11', to: '2026-11-20', days: TEN_DAYS });
    expect(resolved.previousRange.toExclusive.toISOString()).toBe(resolved.range.from.toISOString());
  });

  it('a one-day period (today)', () => {
    const resolved = resolvePeriod({ from: '2026-11-30', to: '2026-11-30' }, NOON_UTC);
    expect(resolved.period.days).toBe(1);
    expect(resolved.previous).toEqual({ from: '2026-11-29', to: '2026-11-29', days: 1 });
  });

  it('to in the future is clipped to today', () => {
    expect(resolvePeriod({ from: '2026-11-25', to: '2027-01-15' }, NOON_UTC).period).toEqual({ from: '2026-11-25', to: '2026-11-30', days: SIX_DAYS });
  });

  it('from after to → invalid_period', () => {
    expect(codeOf(() => resolvePeriod({ from: '2026-11-20', to: '2026-11-10' }, NOON_UTC))).toBe('invalid_period');
  });

  it('367 days → invalid_period; 366 accepted', () => {
    expect(codeOf(() => resolvePeriod({ from: '2025-11-29', to: '2026-11-30' }, NOON_UTC))).toBe('invalid_period');
    expect(resolvePeriod({ from: '2025-11-30', to: '2026-11-30' }, NOON_UTC).period.days).toBe(THREE_SIXTY_SIX);
  });

  it('malformed date → invalid_period', () => {
    expect(codeOf(() => resolvePeriod({ from: '30/11/2026' }, NOON_UTC))).toBe('invalid_period');
    expect(codeOf(() => resolvePeriod({ to: '2026-02-30' }, NOON_UTC))).toBe('invalid_period');
  });
});
