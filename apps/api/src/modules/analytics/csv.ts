/** One CSV cell value. */
export type CsvValue = string | number | null;

const BOM = '﻿';
const LINE_END = '\r\n';

// A field that must be quoted: it holds a comma, a quote or a line break. Matches "a,b", 'say "hi"', "a\nb"; rejects "plain".
// https://regex101.com/?flavor=javascript&regex=%5B%22%2C%5Cr%5Cn%5D&testString=a%2Cb
const NEEDS_QUOTES = /[",\r\n]/;
// A value a spreadsheet would run as a formula. Matches "=SUM(A1)", "+213", "-5", "@cmd"; rejects "0555".
// https://regex101.com/?flavor=javascript&regex=%5E%5B%3D%2B%5C-%40%5D&testString=%3DSUM(A1)
const FORMULA_START = /^[=+\-@]/;

const cell = (value: CsvValue): string => {
  if (value === null) return '';
  if (typeof value === 'number') return String(value);
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return NEEDS_QUOTES.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

/**
 * CSV for spreadsheets: UTF-8 with a BOM (Excel reads Arabic names), CRLF
 * line ends, quotes doubled, and values that would start a formula
 * prefixed with an apostrophe (CSV injection).
 */
export const toCsv = (columns: readonly string[], rows: readonly (readonly CsvValue[])[]): string =>
  `${BOM}${[columns.map(cell).join(','), ...rows.map((row) => row.map(cell).join(','))].join(LINE_END)}${LINE_END}`;
