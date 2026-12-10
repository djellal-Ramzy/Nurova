import { NEW_ARRIVALS_COUNT } from '@nuvora/validation';
import { describe, expect, test } from 'vitest';
import { railShownCount } from './rail-preview-shown';

const PLENTY = 40;

describe('railShownCount', () => {
  test('a rail shows at most its count', () => {
    expect(railShownCount(PLENTY, 'best_sellers', NEW_ARRIVALS_COUNT.min)).toBe(NEW_ARRIVALS_COUNT.min);
  });

  test('an empty count field previews as the fallback count, not as nothing', () => {
    expect(railShownCount(PLENTY, 'best_sellers', Number.NaN)).toBe(NEW_ARRIVALS_COUNT.fallback);
  });

  test('picked products all show, whatever the count', () => {
    expect(railShownCount(PLENTY, 'picked', NEW_ARRIVALS_COUNT.min)).toBe(PLENTY);
  });

  test('no products shows nothing', () => {
    expect(railShownCount(0, 'best_sellers', NEW_ARRIVALS_COUNT.fallback)).toBe(0);
    expect(railShownCount(undefined, 'best_sellers', NEW_ARRIVALS_COUNT.fallback)).toBe(0);
  });
});
