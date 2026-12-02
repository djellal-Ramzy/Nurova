/** Content languages of the catalogue; Arabic is required, the others optional. */
export const CONTENT_LOCALES = ['ar', 'fr', 'en'] as const;
export type ContentLocale = (typeof CONTENT_LOCALES)[number];
export const REQUIRED_CONTENT_LOCALE: ContentLocale = 'ar';

export const SLUG_MAX_LENGTH = 120;

// A URL slug: lowercase Latin letters and digits in groups joined by single hyphens.
// Matches "robes-ete-2026", "t-shirt"; rejects "Robes", "robes--ete", "-robes", "فساتين".
// https://regex101.com/?flavor=javascript&regex=%5E%5Ba-z0-9%5D%2B%28%3F%3A-%5Ba-z0-9%5D%2B%29*%24&flags=gm&testString=robes-ete-2026%0At-shirt%0ARobes%0Arobes--ete%0A-robes
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const isValidSlug = (value: string): boolean => value.length <= SLUG_MAX_LENGTH && SLUG_PATTERN.test(value);

// An attribute's technical key: a lowercase letter, then up to 49 lowercase letters, digits or "_".
// Matches "ram", "screen_size"; rejects "RAM", "2g", "screen-size".
// https://regex101.com/?flavor=javascript&regex=%5E%5Ba-z%5D%5Ba-z0-9_%5D%7B0%2C49%7D%24&flags=gm&testString=ram%0Ascreen_size%0ARAM%0A2g%0Ascreen-size
export const ATTRIBUTE_CODE_PATTERN = /^[a-z][a-z0-9_]{0,49}$/;
