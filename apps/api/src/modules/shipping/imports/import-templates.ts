import { DELIVERY_MODES, type DeliveryMode } from '@nuvora/contracts';
import type { CsvRow, CsvTable } from './csv.js';

/**
 * NUVORA's own CSV templates for coverage and rates: one format that works
 * for any provider, whatever file it sends. (A provider's official file
 * format gets its own reader only once that format has been reviewed.)
 */

export type ImportError = { line: number; field: string | null; message: string };
export type ImportReference = { wilayaIds: ReadonlySet<number>; communeWilaya: ReadonlyMap<number, number>; enabledModes: readonly DeliveryMode[] };
export type CoverageRow = { wilayaId: number; communeId: number | null; supportsHome: boolean; supportsStopDesk: boolean };
export type RateRow = { wilayaId: number; deliveryMode: DeliveryMode; maxWeightGrams: number | null; customerFee: string; carrierCost: string; returnCost: string | null };
export type Validated<T> = { rows: T[]; errors: ImportError[] };

type Columns = { required: readonly string[]; optional: readonly string[] };

export const COVERAGE_COLUMNS: Columns = { required: ['wilaya_code'], optional: ['commune_code', 'home', 'stop_desk'] };
export const RATE_COLUMNS: Columns = { required: ['wilaya_code', 'delivery_mode', 'customer_fee', 'carrier_cost'], optional: ['max_weight_grams', 'return_cost'] };

/** What staff download to fill in: the header and one example line, marked as a comment. */
export const TEMPLATES: Readonly<Record<'coverage' | 'rates', string>> = {
  coverage: 'wilaya_code,commune_code,home,stop_desk\n# 16,1605,yes,no   (leave commune_code empty to cover the whole wilaya)\n',
  rates: 'wilaya_code,delivery_mode,max_weight_grams,customer_fee,carrier_cost,return_cost\n# 16,home,,600.00,450.00,200.00   (leave max_weight_grams empty for the default band)\n',
};

const HEADER_LINE = 1;
const MAX_WEIGHT_GRAMS = 100_000;
const MONEY_DECIMALS = 2;
const TRUE_WORDS: ReadonlySet<string> = new Set(['yes', 'y', 'oui', 'o', 'true', '1', 'نعم']);
const FALSE_WORDS: ReadonlySet<string> = new Set(['no', 'n', 'non', 'false', '0', 'لا']);

// A DZD amount: digits, optionally up to two decimals. Matches "900", "700.5", "500.00"; rejects "-1", "abc", "1.234".
// https://regex101.com/?flavor=javascript&regex=%5E%5Cd%7B1%2C9%7D(%5C.%5Cd%7B1%2C2%7D)%3F%24&testString=900%0A700.5%0A500.00%0A-1%0Aabc%0A1.234
const AMOUNT = /^\d{1,9}(\.\d{1,2})?$/;
// A positive whole number. Matches "16", "2000"; rejects "-5", "1.5", "abc", "0".
// https://regex101.com/?flavor=javascript&regex=%5E%5B1-9%5D%5Cd*%24&testString=16%0A2000%0A-5%0A1.5%0Aabc%0A0
const POSITIVE_INTEGER = /^[1-9]\d*$/;

/** Missing or unknown columns: the whole file is refused before any line is read. */
const headerErrors = (header: readonly string[], columns: Columns): ImportError[] => {
  const known = new Set([...columns.required, ...columns.optional]);
  return [
    ...columns.required.filter((column) => !header.includes(column)).map((column) => ({ line: HEADER_LINE, field: null, message: `Missing column: ${column}` })),
    ...header.filter((column) => !known.has(column)).map((column) => ({ line: HEADER_LINE, field: null, message: `Unknown column: ${column}` })),
  ];
};

const reader = (header: readonly string[], row: CsvRow) => (column: string): string => {
  const index = header.indexOf(column);
  return index < 0 ? '' : (row.cells[index] ?? '').trim();
};

/** "700.5" → "700.50", without floating point. */
const toAmount = (value: string): string => {
  const [units = '0', cents = ''] = value.split('.');
  return `${units}.${cents.padEnd(MONEY_DECIMALS, '0')}`;
};

const parseFlag = (value: string): boolean | null => {
  const word = value.toLowerCase();
  if (word === '') return true;
  if (TRUE_WORDS.has(word)) return true;
  return FALSE_WORDS.has(word) ? false : null;
};

type LineOutcome<T> = { row: T; key: string } | { error: ImportError } | { row: T; key: string; error: ImportError };

/** Runs a line validator over every row; a repeated key is reported against its first line. */
const validateTable = <T>(table: CsvTable, columns: Columns, check: (read: (column: string) => string, line: number) => LineOutcome<T>, duplicate: { field: string; message: (line: number) => string }): Validated<T> => {
  const header = headerErrors(table.header, columns);
  if (header.length > 0) return { rows: [], errors: header };
  const walk = table.rows.reduce<{ rows: T[]; errors: ImportError[]; seen: Map<string, number> }>(
    (state, csvRow) => {
      const outcome = check(reader(table.header, csvRow), csvRow.line);
      if (!('key' in outcome)) return { ...state, errors: [...state.errors, outcome.error] };
      const first = state.seen.get(outcome.key);
      if (first !== undefined) return { ...state, errors: [...state.errors, { line: csvRow.line, field: duplicate.field, message: duplicate.message(first) }] };
      const seen = new Map(state.seen).set(outcome.key, csvRow.line);
      if ('error' in outcome) return { ...state, seen, errors: [...state.errors, outcome.error] };
      return { ...state, seen, rows: [...state.rows, outcome.row] };
    },
    { rows: [], errors: [], seen: new Map() },
  );
  return { rows: walk.rows, errors: walk.errors };
};

const fail = (line: number, field: string, message: string): { error: ImportError } => ({ error: { line, field, message } });

const placeOf = (read: (column: string) => string, line: number, reference: ImportReference): { wilayaId: number; communeId: number | null } | { error: ImportError } => {
  const wilayaText = read('wilaya_code');
  if (!POSITIVE_INTEGER.test(wilayaText) || !reference.wilayaIds.has(Number(wilayaText))) return fail(line, 'wilaya_code', 'Unknown wilaya');
  const wilayaId = Number(wilayaText);
  const communeText = read('commune_code');
  if (communeText === '') return { wilayaId, communeId: null };
  if (!POSITIVE_INTEGER.test(communeText) || !reference.communeWilaya.has(Number(communeText))) return fail(line, 'commune_code', 'Unknown commune');
  if (reference.communeWilaya.get(Number(communeText)) !== wilayaId) return fail(line, 'commune_code', 'This commune is not in the wilaya');
  return { wilayaId, communeId: Number(communeText) };
};

export const validateCoverage = (table: CsvTable, reference: ImportReference): Validated<CoverageRow> =>
  validateTable<CoverageRow>(
    table,
    COVERAGE_COLUMNS,
    (read, line) => {
      const place = placeOf(read, line, reference);
      if ('error' in place) return place;
      const key = `${place.wilayaId}:${place.communeId ?? ''}`;
      const supportsHome = parseFlag(read('home'));
      const supportsStopDesk = parseFlag(read('stop_desk'));
      const row = { ...place, supportsHome: supportsHome ?? true, supportsStopDesk: supportsStopDesk ?? true };
      if (supportsHome === null) return { row, key, ...fail(line, 'home', 'Use yes or no') };
      if (supportsStopDesk === null) return { row, key, ...fail(line, 'stop_desk', 'Use yes or no') };
      return { row, key };
    },
    { field: 'commune_code', message: (first) => `Same place as line ${first}` },
  );

const amountError = (read: (column: string) => string, line: number, column: string, optional: boolean): { error: ImportError } | null => {
  const value = read(column);
  if (optional && value === '') return null;
  return AMOUNT.test(value) ? null : fail(line, column, 'An amount like 600 or 600.00');
};

export const validateRates = (table: CsvTable, reference: ImportReference): Validated<RateRow> =>
  validateTable<RateRow>(
    table,
    RATE_COLUMNS,
    (read, line) => {
      const place = placeOf(read, line, reference);
      if ('error' in place) return place;
      const mode = read('delivery_mode').toLowerCase();
      if (!(DELIVERY_MODES as readonly string[]).includes(mode)) return fail(line, 'delivery_mode', 'Use home or stop_desk');
      const deliveryMode = mode as DeliveryMode;
      if (!reference.enabledModes.includes(deliveryMode)) return fail(line, 'delivery_mode', 'This delivery method is not enabled on the connection');
      const weightText = read('max_weight_grams');
      if (weightText !== '' && (!POSITIVE_INTEGER.test(weightText) || Number(weightText) > MAX_WEIGHT_GRAMS)) return fail(line, 'max_weight_grams', `Grams between 1 and ${MAX_WEIGHT_GRAMS}, or empty`);
      const maxWeightGrams = weightText === '' ? null : Number(weightText);
      const key = `${place.wilayaId}:${deliveryMode}:${maxWeightGrams ?? ''}`;
      const problem = amountError(read, line, 'customer_fee', false) ?? amountError(read, line, 'carrier_cost', false) ?? amountError(read, line, 'return_cost', true);
      const returnText = read('return_cost');
      const row: RateRow = {
        wilayaId: place.wilayaId,
        deliveryMode,
        maxWeightGrams,
        customerFee: AMOUNT.test(read('customer_fee')) ? toAmount(read('customer_fee')) : '0.00',
        carrierCost: AMOUNT.test(read('carrier_cost')) ? toAmount(read('carrier_cost')) : '0.00',
        returnCost: AMOUNT.test(returnText) ? toAmount(returnText) : null,
      };
      return problem ? { row, key, ...problem } : { row, key };
    },
    { field: 'wilaya_code', message: (first) => `Same rate as line ${first}` },
  );
