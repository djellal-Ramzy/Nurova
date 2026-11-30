import { MAX_CLICK_ID_LENGTH, MAX_VALUE_LENGTH, sanitizeAttribution, sanitizeTouch } from './attribution-sanitizer.js';

const NOW = new Date('2026-11-30T10:00:00.000Z');
/** Longer than any kept value. */
const OVERSIZED_LENGTH = 1000;
const LONG = 'x'.repeat(OVERSIZED_LENGTH);
/** A number where text is expected. */
const NOT_A_STRING = 42;
const TEN_MINUTES_LATER = '2026-11-30T10:10:00.000Z';

describe('attribution sanitizer', () => {
  it('unknown keys dropped, known ones kept', () => {
    expect(sanitizeTouch({ utm_source: 'facebook', utm_medium: 'cpc', password: 'x', __proto__: { a: 1 }, extra: { nested: true } }, NOW)).toEqual({ utm_source: 'facebook', utm_medium: 'cpc' });
  });

  it('values truncated; click ids get more room; non-strings and blanks dropped', () => {
    const touch = sanitizeTouch({ utm_campaign: LONG, fbclid: LONG, utm_term: NOT_A_STRING, utm_content: '   ' }, NOW);
    expect(touch.utm_campaign).toHaveLength(MAX_VALUE_LENGTH);
    expect(touch.fbclid).toHaveLength(MAX_CLICK_ID_LENGTH);
    expect(touch).not.toHaveProperty('utm_term');
    expect(touch).not.toHaveProperty('utm_content');
  });

  it('landing page keeps its path only; referrer keeps its host only; control characters removed', () => {
    expect(sanitizeTouch({ landing_path: '/ar/products/shirt?utm_source=x&phone=0555#top', referrer_host: 'https://m.facebook.com/some/path?u=1', utm_source: 'tik\ntok' }, NOW)).toEqual({
      landing_path: '/ar/products/shirt',
      referrer_host: 'm.facebook.com',
      utm_source: 'tiktok',
    });
    expect(sanitizeTouch({ landing_path: 'https://evil.example/x', referrer_host: 'not a host' }, NOW)).toEqual({});
    expect(sanitizeTouch({ landing_path: '//evil.example/x' }, NOW)).toEqual({});
  });

  it('touch time kept when it is a real past time, dropped when in the future or invalid', () => {
    expect(sanitizeTouch({ at: '2026-11-29T08:00:00Z' }, NOW)).toEqual({ at: '2026-11-29T08:00:00.000Z' });
    expect(sanitizeTouch({ at: TEN_MINUTES_LATER }, NOW)).toEqual({});
    expect(sanitizeTouch({ at: 'yesterday' }, NOW)).toEqual({});
  });

  it('fbp/fbc/ttp only with ads consent', () => {
    const input = { lastTouch: { utm_source: 'meta' }, fbp: 'fb.1.1700000000000.123', fbc: 'fb.1.1700000000000.abc', ttp: 'ttp-1' };
    expect(sanitizeAttribution(input, false, NOW)?.browserIds).toEqual({ fbp: null, fbc: null, ttp: null });
    expect(sanitizeAttribution(input, true, NOW)?.browserIds).toEqual({ fbp: 'fb.1.1700000000000.123', fbc: 'fb.1.1700000000000.abc', ttp: 'ttp-1' });
    // Browser ids alone, without consent, are nothing to store.
    expect(sanitizeAttribution({ fbp: 'fb.1.1.1' }, false, NOW)).toBeNull();
  });

  it('first touch kept as sent; one touch stands for both; nothing usable → null', () => {
    const result = sanitizeAttribution({ firstTouch: { utm_source: 'google', at: '2026-11-01T00:00:00Z' }, lastTouch: { utm_source: 'facebook' } }, false, NOW);
    expect(result).toMatchObject({ firstTouch: { utm_source: 'google' }, lastTouch: { utm_source: 'facebook' } });
    expect(sanitizeAttribution({ lastTouch: { utm_source: 'tiktok' } }, false, NOW)).toMatchObject({ firstTouch: { utm_source: 'tiktok' }, lastTouch: { utm_source: 'tiktok' } });
    expect(sanitizeAttribution({ firstTouch: { at: '2026-11-01T00:00:00Z' } }, false, NOW)).toBeNull();
    expect(sanitizeAttribution('not an object', true, NOW)).toBeNull();
    expect(sanitizeAttribution([], true, NOW)).toBeNull();
  });
});
