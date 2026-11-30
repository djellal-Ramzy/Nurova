import { BadRequestException } from '@nestjs/common';
import { DEFAULT_PERIOD_DAYS, MAX_PERIOD_DAYS, STORE_TIME_ZONE, type AnalyticsPeriodQuery, type ResolvedPeriod } from '@nuvora/contracts';

const MS_PER_DAY = 86_400_000;
const MS_PER_MINUTE = 60_000;

/** A UTC instant range: `from` inclusive, `toExclusive` exclusive. */
export type InstantRange = { from: Date; toExclusive: Date };

export type PeriodResolution = { period: ResolvedPeriod; previous: ResolvedPeriod; range: InstantRange; previousRange: InstantRange };

// An ISO calendar date. Accepts "2026-11-30"; rejects "30/11/2026", "2026-11-3", "2026-11-30T00:00".
// https://regex101.com/?flavor=javascript&regex=%5E%5Cd%7B4%7D-%5Cd%7B2%7D-%5Cd%7B2%7D%24&testString=2026-11-30
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const invalid = (message: string): BadRequestException => new BadRequestException({ message, code: 'invalid_period' });

/** Calendar date arithmetic on `YYYY-MM-DD`, time zone free (UTC noon avoids any edge). */
const dayNumber = (date: string): number => {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / MS_PER_DAY;
};
const dateOfDayNumber = (day: number): string => new Date(day * MS_PER_DAY).toISOString().split('T')[0] ?? '';

const parseDate = (value: string | undefined): number | null => {
  if (value === undefined) return null;
  if (!ISO_DATE.test(value)) throw invalid('Dates are YYYY-MM-DD');
  const day = dayNumber(value);
  // "2026-02-30" rolls over to March: refuse it instead of guessing.
  if (dateOfDayNumber(day) !== value) throw invalid('This date does not exist');
  return day;
};

const storeDateParts = new Intl.DateTimeFormat('en-CA', { timeZone: STORE_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** The store's calendar date at `instant`. */
const storeDateOf = (instant: Date): string => {
  const parts = Object.fromEntries(storeDateParts.formatToParts(instant).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};

/** Minutes the store's clock is ahead of UTC at `instant`. */
const offsetMinutesAt = (instant: Date): number => {
  const parts = Object.fromEntries(storeDateParts.formatToParts(instant).map((part) => [part.type, part.value]));
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
  return Math.round((asUtc - Math.floor(instant.getTime() / MS_PER_MINUTE) * MS_PER_MINUTE) / MS_PER_MINUTE);
};

/** The UTC instant at which the store's calendar day `day` begins. */
const startOfStoreDay = (day: number): Date => {
  const utcMidnight = day * MS_PER_DAY;
  return new Date(utcMidnight - offsetMinutesAt(new Date(utcMidnight)) * MS_PER_MINUTE);
};

const rangeOf = (firstDay: number, lastDay: number): InstantRange => ({ from: startOfStoreDay(firstDay), toExclusive: startOfStoreDay(lastDay + 1) });
const periodOf = (firstDay: number, lastDay: number): ResolvedPeriod => ({ from: dateOfDayNumber(firstDay), to: dateOfDayNumber(lastDay), days: lastDay - firstDay + 1 });

/**
 * The period a dashboard or report covers (spec §9): store calendar dates,
 * both inclusive; the last 30 days ending today by default; `to` after
 * today is clipped to today; at most 366 days. The previous period has the
 * same length and ends the day before.
 */
export const resolvePeriod = (query: AnalyticsPeriodQuery, now: Date): PeriodResolution => {
  const today = dayNumber(storeDateOf(now));
  const requestedTo = parseDate(query.to);
  const lastDay = Math.min(requestedTo ?? today, today);
  const firstDay = parseDate(query.from) ?? lastDay - DEFAULT_PERIOD_DAYS + 1;
  if (firstDay > lastDay) throw invalid('The start must be on or before the end');
  const days = lastDay - firstDay + 1;
  if (days > MAX_PERIOD_DAYS) throw invalid(`At most ${MAX_PERIOD_DAYS} days`);
  const previousLast = firstDay - 1;
  const previousFirst = previousLast - days + 1;
  return { period: periodOf(firstDay, lastDay), previous: periodOf(previousFirst, previousLast), range: rangeOf(firstDay, lastDay), previousRange: rangeOf(previousFirst, previousLast) };
};
