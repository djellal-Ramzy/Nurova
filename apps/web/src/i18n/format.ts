import { LOCALE_DEFINITIONS, type Locale } from './config';

const CURRENCY = 'DZD';
const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3_600;
const SECONDS_PER_DAY = 86_400;
const SECONDS_PER_MONTH = 2_592_000;
const SECONDS_PER_YEAR = 31_536_000;

const RELATIVE_STEPS: ReadonlyArray<{ unit: Intl.RelativeTimeFormatUnit; seconds: number }> = [
  { unit: 'year', seconds: SECONDS_PER_YEAR },
  { unit: 'month', seconds: SECONDS_PER_MONTH },
  { unit: 'day', seconds: SECONDS_PER_DAY },
  { unit: 'hour', seconds: SECONDS_PER_HOUR },
  { unit: 'minute', seconds: SECONDS_PER_MINUTE },
];

// A "{name}" placeholder: in "Page {page} of {total}" it matches "{page}" → "page" and
// "{total}" → "total"; "no placeholder" and "{ spaced }" are left alone.
// https://regex101.com/?flavor=javascript&regex=%5C%7B(%5Cw%2B)%5C%7D&flags=g&testString=Page%20%7Bpage%7D%20of%20%7Btotal%7D%0Ano%20placeholder%0A%7B%20spaced%20%7D
const PLACEHOLDER = /\{(\w+)\}/g;

/** Replaces `{name}` placeholders. Unknown placeholders are left visible so gaps are noticed. */
export const fill = (template: string, values: Readonly<Record<string, string | number>>): string =>
  template.replace(PLACEHOLDER, (placeholder, key: string) =>
    key in values ? String(values[key]) : placeholder,
  );

export const formatNumber = (locale: Locale, value: number): string =>
  new Intl.NumberFormat(LOCALE_DEFINITIONS[locale].intl).format(value);

/** Algerian dinar amounts. Centimes are not used in retail prices. */
export const formatPrice = (locale: Locale, amount: number): string =>
  new Intl.NumberFormat(LOCALE_DEFINITIONS[locale].intl, {
    style: 'currency',
    currency: CURRENCY,
    maximumFractionDigits: 0,
  }).format(amount);

export const formatDate = (locale: Locale, iso: string): string =>
  new Intl.DateTimeFormat(LOCALE_DEFINITIONS[locale].intl, { dateStyle: 'medium' }).format(
    new Date(iso),
  );

export const formatDateTime = (locale: Locale, iso: string): string =>
  new Intl.DateTimeFormat(LOCALE_DEFINITIONS[locale].intl, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso));

/** "3 days ago", "in 2 hours". `now` is injected so callers stay pure and testable. */
export const formatRelative = (locale: Locale, iso: string, now: number): string => {
  const deltaSeconds = Math.round((new Date(iso).getTime() - now) / MS_PER_SECOND);
  const formatter = new Intl.RelativeTimeFormat(LOCALE_DEFINITIONS[locale].intl, {
    numeric: 'auto',
  });
  const step = RELATIVE_STEPS.find(({ seconds }) => Math.abs(deltaSeconds) >= seconds);
  return step
    ? formatter.format(Math.round(deltaSeconds / step.seconds), step.unit)
    : formatter.format(0, 'minute');
};
