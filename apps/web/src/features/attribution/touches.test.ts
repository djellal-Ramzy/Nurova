import { describe, expect, it } from 'vitest';
import { adsConsentOf, checkoutAttribution, decodeTouch, encodeTouch, touchFromRequest } from './touches';

const NOW = new Date('2026-11-30T10:00:00.000Z');
const MAX_VALUE_LENGTH = 200;
const MAX_CLICK_ID_LENGTH = 500;
/** Longer than both caps. */
const LONG = 'x'.repeat(MAX_CLICK_ID_LENGTH + MAX_VALUE_LENGTH);

describe('attribution touches', () => {
  it('campaign parameters make a touch: path without query, external referrer host, time', () => {
    const url = new URL('https://shop.example/ar/products/shirt?utm_source=facebook&utm_campaign=winter&fbclid=abc&color=red');
    expect(touchFromRequest(url, 'https://m.facebook.com/story?id=1', true, NOW)).toEqual({
      utm_source: 'facebook',
      utm_campaign: 'winter',
      fbclid: 'abc',
      landing_path: '/ar/products/shirt',
      referrer_host: 'm.facebook.com',
      at: NOW.toISOString(),
    });
  });

  it('no campaign: a first visit from another site is a touch; our own pages and returning visitors are not', () => {
    const url = new URL('https://shop.example/ar');
    expect(touchFromRequest(url, 'https://www.google.com/', false, NOW)).toMatchObject({ referrer_host: 'www.google.com' });
    expect(touchFromRequest(url, 'https://www.google.com/', true, NOW)).toBeNull();
    expect(touchFromRequest(url, 'https://shop.example/ar/cart', false, NOW)).toBeNull();
    expect(touchFromRequest(url, null, false, NOW)).toBeNull();
  });

  it('values capped; click ids get more room', () => {
    const touch = touchFromRequest(new URL(`https://shop.example/ar?utm_term=${LONG}&gclid=${LONG}`), null, false, NOW);
    expect(touch?.utm_term).toHaveLength(MAX_VALUE_LENGTH);
    expect(touch?.gclid).toHaveLength(MAX_CLICK_ID_LENGTH);
  });

  it('touch cookie round trip; unreadable values ignored', () => {
    const touch = { utm_source: 'tiktok', landing_path: '/ar' };
    expect(decodeTouch(encodeTouch(touch))).toEqual(touch);
    expect(decodeTouch('%7Bbroken')).toBeUndefined();
    expect(decodeTouch(encodeURIComponent('[1]'))).toBeUndefined();
    expect(decodeTouch(undefined)).toBeUndefined();
  });

  it('ads consent only when the banner said yes', () => {
    expect(adsConsentOf(encodeURIComponent('{"ads":true}'))).toBe(true);
    expect(adsConsentOf(encodeURIComponent('{"ads":false}'))).toBe(false);
    expect(adsConsentOf('garbage')).toBe(false);
    expect(adsConsentOf(undefined)).toBe(false);
  });

  it('checkout sends touches; pixel ids and consent only when the visitor answered', () => {
    const touch = encodeTouch({ utm_source: 'meta' });
    const base = `nv_ft=${touch}; nv_lt=${touch}; _fbp=fb.1.1.2; other=1`;
    expect(checkoutAttribution(base)).toEqual({ attribution: { firstTouch: { utm_source: 'meta' }, lastTouch: { utm_source: 'meta' } } });
    expect(checkoutAttribution(`${base}; nv_consent=${encodeURIComponent('{"ads":false}')}`)).toEqual({
      attribution: { firstTouch: { utm_source: 'meta' }, lastTouch: { utm_source: 'meta' } },
      consent: { ads: false },
    });
    expect(checkoutAttribution(`${base}; nv_consent=${encodeURIComponent('{"ads":true}')}`)).toEqual({
      attribution: { firstTouch: { utm_source: 'meta' }, lastTouch: { utm_source: 'meta' }, fbp: 'fb.1.1.2' },
      consent: { ads: true },
    });
    expect(checkoutAttribution(`_fbp=%E0%A4%A; nv_consent=${encodeURIComponent('{"ads":true}')}`)).toEqual({ consent: { ads: true } });
    expect(checkoutAttribution('')).toEqual({});
  });
});
