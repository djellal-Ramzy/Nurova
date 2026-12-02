// Combining marks left by NFD decomposition ("é" becomes "e" + U+0301). Matches the accent of "é"; rejects "e".
// https://regex101.com/?flavor=javascript&regex=%5B%5Cu0300-%5Cu036f%5D&flags=gu&testString=e%CC%81%0Ae
const COMBINING_MARKS = /[̀-ͯ]/g;

// Runs of anything that is not a lowercase Latin letter or digit. In "robe d'ete 2026" it finds " ", "'", " ".
// https://regex101.com/?flavor=javascript&regex=%5B%5Ea-z0-9%5D%2B&flags=g&testString=robe%20d%27ete%202026
const NON_SLUG = /[^a-z0-9]+/g;

// Hyphens at either end. Matches the hyphens of "-robe-"; rejects "robe".
// https://regex101.com/?flavor=javascript&regex=%5E-%2B%7C-%2B%24&flags=g&testString=-robe-%0Arobe
const EDGE_HYPHENS = /^-+|-+$/g;

/** A URL slug from a Latin title: lowercase, no accents, words joined by hyphens. Arabic text gives "" (slugs are Latin). */
export const slugify = (title: string): string =>
  title.normalize('NFD').replace(COMBINING_MARKS, '').toLowerCase().replace(NON_SLUG, '-').replace(EDGE_HYPHENS, '');
