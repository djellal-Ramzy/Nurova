import { describe, expect, it } from 'vitest';
import { changePercent, changePoints, formatMoney, formatRate, formatSignedPercent, formatSignedPoints, formatStoreDay } from './format';

const HALF = 0.5;
const TWO = 2;
const THREE = 3;
const TWO_THIRDS = TWO / THREE;
const PERCENT = 100;
// French groups thousands with a (narrow) space: matches "1 284 600"; rejects "1284600".
// https://regex101.com/?flavor=javascript&flags=u&regex=1%5Cs284%5Cs600&testString=1%20284%20600
const FRENCH_THOUSANDS = /1\s284\s600/u;
const TWELVE_PERCENT = 0.12;
const MINUS_THREE = -3;

describe('analytics formatting', () => {
  it('money from a decimal string, per locale', () => {
    expect(formatMoney('fr', '1284600.00')).toMatch(FRENCH_THOUSANDS);
    expect(formatMoney('en', '1284600.00')).toContain('1,284,600');
    expect(formatMoney('fr', null)).toBe('—');
  });

  it('rates as whole percentages; nothing decided yet is a dash', () => {
    expect(formatRate('en', TWO_THIRDS)).toBe('67%');
    expect(formatRate('fr', null)).toBe('—');
  });

  it('change against the previous period: percent for amounts, points for rates', () => {
    expect(changePercent(TWELVE_PERCENT + 1, 1)).toBeCloseTo(TWELVE_PERCENT);
    expect(changePercent(1, 0)).toBeNull();
    expect(changePoints(HALF, TWO_THIRDS)).toBeCloseTo((HALF - TWO_THIRDS) * PERCENT);
    expect(changePoints(null, HALF)).toBeNull();
    expect(formatSignedPercent('en', TWELVE_PERCENT)).toBe('+12%');
    expect(formatSignedPoints('en', MINUS_THREE, 'pts')).toBe('−3 pts');
    expect(formatSignedPercent('en', null)).toBe('—');
  });

  it('a store calendar day prints as that day in any browser time zone', () => {
    expect(formatStoreDay('en', '2026-11-01')).toBe('1 Nov 2026');
  });
});
