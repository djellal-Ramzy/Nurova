import { LOCALE_DEFINITIONS, type Locale } from '@/i18n/config';
import { formatPrice } from '@/i18n/format';

/** Shown where a figure has no value yet (nothing delivered, nothing decided). */
export const NO_VALUE = '—';
const PERCENT = 100;
const MINUS = '−';

/** A decimal string from the API as dinars, in the locale's format. */
export const formatMoney = (locale: Locale, value: string | null | undefined): string => (value === null || value === undefined ? NO_VALUE : formatPrice(locale, Number(value)));

/** A rate in [0, 1] as a whole percentage. */
export const formatRate = (locale: Locale, value: number | null): string =>
  value === null ? NO_VALUE : new Intl.NumberFormat(LOCALE_DEFINITIONS[locale].intl, { style: 'percent', maximumFractionDigits: 0 }).format(value);

/** Relative change of an amount or count; null when there was nothing before. */
export const changePercent = (current: number, previous: number): number | null => (previous === 0 ? null : (current - previous) / previous);

/** Change of a rate, in percentage points. */
export const changePoints = (current: number | null, previous: number | null): number | null => (current === null || previous === null ? null : (current - previous) * PERCENT);

/** "+12%" / "−3%" (a real minus sign); nothing to compare → a dash. */
export const formatSignedPercent = (locale: Locale, value: number | null): string =>
  value === null
    ? NO_VALUE
    : new Intl.NumberFormat(LOCALE_DEFINITIONS[locale].intl, { style: 'percent', maximumFractionDigits: 0, signDisplay: 'exceptZero' }).format(value).replace('-', MINUS);

/** "+2 pts" / "−3 pts" with the locale's own unit word. */
export const formatSignedPoints = (locale: Locale, points: number | null, unit: string): string =>
  points === null
    ? NO_VALUE
    : `${new Intl.NumberFormat(LOCALE_DEFINITIONS[locale].intl, { maximumFractionDigits: 0, signDisplay: 'exceptZero' }).format(points).replace('-', MINUS)} ${unit}`;

/** A store calendar day ("YYYY-MM-DD") as a medium date; read as UTC so it never shifts a day. */
export const formatStoreDay = (locale: Locale, day: string): string =>
  new Intl.DateTimeFormat(LOCALE_DEFINITIONS[locale].intl, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
