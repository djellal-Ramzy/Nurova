import { STORE_TIME_ZONE, type AnalyticsPeriodQuery } from '@nuvora/contracts';

/** What the period picker shows; kept in the URL so a view can be shared. */
export type PeriodSelection = { kind: 'today' | '7d' | '30d' | 'month' } | { kind: 'custom'; from: string; to: string };

const PRESETS = ['today', '7d', '30d', 'month'] as const;
const DEFAULT: PeriodSelection = { kind: '30d' };
const MS_PER_DAY = 86_400_000;
const WEEK_DAYS = 7;
const MONTH_DAYS = 30;

// A calendar date, "YYYY-MM-DD". Accepts "2026-11-30"; rejects "30/11/2026" and "yesterday".
// https://regex101.com/?flavor=javascript&regex=%5E%5Cd%7B4%7D-%5Cd%7B2%7D-%5Cd%7B2%7D%24&testString=2026-11-30
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const isPreset = (value: string | null): value is (typeof PRESETS)[number] => PRESETS.includes(value as (typeof PRESETS)[number]);

const daysBefore = (date: string, days: number): string => new Date(Date.parse(`${date}T00:00:00Z`) - days * MS_PER_DAY).toISOString().split('T')[0] ?? date;

/** The store's calendar date now (Algiers), whatever the browser's time zone. */
export const storeToday = (now: Date = new Date()): string => new Intl.DateTimeFormat('en-CA', { timeZone: STORE_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

/** `?period=7d`, or `?from&to` for a custom range; anything else is the 30-day default. */
export const periodFromParams = (params: URLSearchParams): PeriodSelection => {
  const from = params.get('from');
  const to = params.get('to');
  if (from && to) return ISO_DATE.test(from) && ISO_DATE.test(to) && from <= to ? { kind: 'custom', from, to } : DEFAULT;
  const period = params.get('period');
  return isPreset(period) ? { kind: period } : DEFAULT;
};

export const paramsFromPeriod = (selection: PeriodSelection): URLSearchParams => {
  if (selection.kind === 'custom') return new URLSearchParams({ from: selection.from, to: selection.to });
  return selection.kind === DEFAULT.kind ? new URLSearchParams() : new URLSearchParams({ period: selection.kind });
};

/** The API query for a selection, given the store's today. */
export const queryOf = (selection: PeriodSelection, today: string): AnalyticsPeriodQuery => {
  const ranges: Readonly<Record<PeriodSelection['kind'], () => AnalyticsPeriodQuery>> = {
    today: () => ({ from: today, to: today }),
    '7d': () => ({ from: daysBefore(today, WEEK_DAYS - 1), to: today }),
    '30d': () => ({ from: daysBefore(today, MONTH_DAYS - 1), to: today }),
    month: () => ({ from: `${today.slice(0, 'YYYY-MM'.length)}-01`, to: today }),
    custom: () => (selection.kind === 'custom' ? { from: selection.from, to: selection.to } : {}),
  };
  return ranges[selection.kind]();
};
