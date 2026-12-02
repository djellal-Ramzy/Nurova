import { describe, expect, test } from 'vitest';
import { isLocale, localizePath, switchLocalePath } from './config';
import { ar } from './dictionaries/ar';
import { en } from './dictionaries/en';
import { fr } from './dictionaries/fr';
import { fill, formatPrice } from './format';

const SAMPLE_PAGE = 2;
const SAMPLE_TOTAL = 5;
const SAMPLE_PRICE_DZD = 2500;

// Invisible bidi controls (LRE…RLO, LRI…PDI, LRM, RLM, ALM). Matches "‎+213"; rejects "+213" and "مثل".
// https://regex101.com/?flavor=javascript&regex=%5B%5Cu202A-%5Cu202E%5Cu2066-%5Cu2069%5Cu200E%5Cu200F%5Cu061C%5D&flags=gu&testString=%E2%80%8E%2B213%0A%2B213%0A%D9%85%D8%AB%D9%84
const BIDI_CONTROL = /[‪-‮⁦-⁩‎‏؜]/u;

describe('locale paths', () => {
  test.each([
    { locale: 'fr', path: '/', expected: '/fr' },
    { locale: 'ar', path: '/shop', expected: '/ar/shop' },
    { locale: 'en', path: 'faq', expected: '/en/faq' },
  ] as const)('localizePath($locale, $path) = $expected', ({ locale, path, expected }) => {
    expect(localizePath(locale, path)).toBe(expected);
  });

  test.each([
    { pathname: '/fr/admin/users', target: 'ar', expected: '/ar/admin/users' },
    { pathname: '/ar', target: 'en', expected: '/en' },
    { pathname: '/shop', target: 'fr', expected: '/fr/shop' },
  ] as const)('switchLocalePath($pathname, $target) = $expected', ({ pathname, target, expected }) => {
    expect(switchLocalePath(pathname, target)).toBe(expected);
  });

  test('isLocale accepts only supported codes', () => {
    expect(isLocale('ar')).toBe(true);
    expect(isLocale('de')).toBe(false);
    expect(isLocale(undefined)).toBe(false);
  });
});

describe('formatting', () => {
  test('fill replaces known placeholders and leaves unknown ones visible', () => {
    expect(fill('Page {page} of {total}', { page: SAMPLE_PAGE, total: SAMPLE_TOTAL })).toBe('Page 2 of 5');
    expect(fill('Hello {name}', {})).toBe('Hello {name}');
  });

  test('prices use the local dinar symbol and no centimes', () => {
    // fr-DZ writes "2 500 DA" (narrow no-break space as the thousands separator).
    const formatted = formatPrice('fr', SAMPLE_PRICE_DZD);
    expect(formatted).toContain('DA');
    expect(formatted).toContain('500');
    expect(formatted).not.toContain(',');
  });
});

describe('dictionaries', () => {
  test.each([
    { name: 'fr', dictionary: fr },
    { name: 'ar', dictionary: ar },
  ])('$name lists as many steps, promises and FAQ entries as en', ({ dictionary }) => {
    expect(dictionary.home.steps).toHaveLength(en.home.steps.length);
    expect(dictionary.home.promises).toHaveLength(en.home.promises.length);
    expect(dictionary.faq.items).toHaveLength(en.faq.items.length);
  });

  test.each([
    { name: 'ar', dictionary: ar },
    { name: 'fr', dictionary: fr },
    { name: 'en', dictionary: en },
  ])('$name copy contains no invisible bidi control characters', ({ dictionary }) => {
    expect(BIDI_CONTROL.test(JSON.stringify(dictionary))).toBe(false);
  });
});
