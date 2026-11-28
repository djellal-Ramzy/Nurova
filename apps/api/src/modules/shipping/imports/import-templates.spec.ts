import { parseCsv } from './csv.js';
import { validateCoverage, validateRates, type ImportReference } from './import-templates.js';

const ALGIERS = 16;
const ORAN = 31;
const BAB_EZZOUAR = 1605;
const HEADER_LINE = 1;
const SECOND_DATA_LINE = 3;
const THIRD_DATA_LINE = 4;
const LIGHT_BAND = 2000;
const LINE_2 = 2;
const LINE_3 = 3;
const LINE_5 = 5;
const LINE_7 = 7;

const reference: ImportReference = { wilayaIds: new Set([ALGIERS, ORAN]), communeWilaya: new Map([[BAB_EZZOUAR, ALGIERS]]), enabledModes: ['home', 'stop_desk'] };

const table = (text: string) => {
  const parsed = parseCsv(text);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.table;
};

describe('CSV parsing', () => {
  it('reads commas or semicolons, quotes, a BOM, CRLF, and skips blank and # lines', () => {
    const parsed = table('﻿wilaya_code;Note\r\n# example line\r\n16;"Alger; centre ""ville"""\r\n\r\n31;Oran\r\n');
    expect(parsed.header).toEqual(['wilaya_code', 'note']);
    expect(parsed.rows).toEqual([
      { line: LINE_3, cells: ['16', 'Alger; centre "ville"'] },
      { line: LINE_5, cells: ['31', 'Oran'] },
    ]);
  });

  it('refuses an empty file and an unclosed quote', () => {
    expect(parseCsv('').ok).toBe(false);
    expect(parseCsv('a,b\n"x,y\n').ok).toBe(false);
  });
});

describe('coverage template', () => {
  it('accepts wilayas, communes and yes/no flags in French, English or digits', () => {
    const result = validateCoverage(table('wilaya_code,commune_code,home,stop_desk\n16,1605,oui,non\n31,,1,yes\n'), reference);
    expect(result.errors).toEqual([]);
    expect(result.rows).toEqual([
      { wilayaId: ALGIERS, communeId: BAB_EZZOUAR, supportsHome: true, supportsStopDesk: false },
      { wilayaId: ORAN, communeId: null, supportsHome: true, supportsStopDesk: true },
    ]);
  });

  it('reports every problem with its line', () => {
    const result = validateCoverage(table('wilaya_code,commune_code,home\n99,,yes\n31,1605,yes\n16,1605,maybe\n16,1605,no\n'), reference);
    expect(result.errors).toEqual([
      { line: LINE_2, field: 'wilaya_code', message: 'Unknown wilaya' },
      { line: SECOND_DATA_LINE, field: 'commune_code', message: 'This commune is not in the wilaya' },
      { line: THIRD_DATA_LINE, field: 'home', message: 'Use yes or no' },
      { line: LINE_5, field: 'commune_code', message: `Same place as line ${THIRD_DATA_LINE}` },
    ]);
  });

  it('refuses unknown or missing columns', () => {
    expect(validateCoverage(table('commune_code\n1605\n'), reference).errors).toEqual([{ line: HEADER_LINE, field: null, message: 'Missing column: wilaya_code' }]);
    expect(validateCoverage(table('wilaya_code,price\n16,100\n'), reference).errors).toEqual([{ line: HEADER_LINE, field: null, message: 'Unknown column: price' }]);
  });
});

describe('rates template', () => {
  it('accepts weight bands, fees and optional return costs', () => {
    const result = validateRates(table('wilaya_code,delivery_mode,max_weight_grams,customer_fee,carrier_cost,return_cost\n16,home,2000,500.00,400.00,\n16,home,,900,700.5,200.00\n'), reference);
    expect(result.errors).toEqual([]);
    expect(result.rows).toEqual([
      { wilayaId: ALGIERS, deliveryMode: 'home', maxWeightGrams: LIGHT_BAND, customerFee: '500.00', carrierCost: '400.00', returnCost: null },
      { wilayaId: ALGIERS, deliveryMode: 'home', maxWeightGrams: null, customerFee: '900.00', carrierCost: '700.50', returnCost: '200.00' },
    ]);
  });

  it('refuses bad modes, amounts, weights, duplicates and methods the connection does not offer', () => {
    const homeOnly: ImportReference = { ...reference, enabledModes: ['home'] };
    const result = validateRates(
      table('wilaya_code,delivery_mode,max_weight_grams,customer_fee,carrier_cost\n16,drone,,500,400\n16,home,-5,500,400\n16,home,,abc,400\n16,stop_desk,,500,400\n31,home,,500,400\n31,home,,600,400\n'),
      homeOnly,
    );
    expect(result.errors.map((error) => [error.line, error.field])).toEqual([
      [LINE_2, 'delivery_mode'],
      [SECOND_DATA_LINE, 'max_weight_grams'],
      [THIRD_DATA_LINE, 'customer_fee'],
      [LINE_5, 'delivery_mode'],
      [LINE_7, 'wilaya_code'],
    ]);
  });
});
