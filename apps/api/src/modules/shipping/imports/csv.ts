export type CsvRow = { line: number; cells: string[] };
export type CsvTable = { header: string[]; rows: CsvRow[] };
export type CsvResult = { ok: true; table: CsvTable } | { ok: false; error: string };

const BOM = '﻿';
const QUOTE = '"';
const COMMENT = '#';

// One field and what ends it: a quoted field ("" is an escaped quote, line breaks allowed inside) or a bare one, then the separator, a line break or the end.
// With ",": matches `"a, ""b"""` + "," and `x` + "\n"; leaves an unclosed `"x` unmatched (reported as an error).
// https://regex101.com/?flavor=javascript&flags=g&regex=(%22(%3F%3A%5B%5E%22%5D%7C%22%22)*%22%7C%5B%5E%2C%5Cr%5Cn%22%5D*)(%2C%7C%5Cr%3F%5Cn%7C%24)&testString=%22a%2C%20%22%22b%22%22%22%2Cx%0A%22x
const fieldPattern = (separator: ';' | ','): RegExp => new RegExp(`("(?:[^"]|"")*"|[^${separator}\\r\\n"]*)(${separator}|\\r?\\n|$)`, 'g');

// A line break, to count lines inside quoted fields. Matches "\n" and "\r\n"; rejects "a".
// https://regex101.com/?flavor=javascript&flags=g&regex=%5Cr%3F%5Cn&testString=a%0Ab%0D%0Ac
const LINE_BREAK = /\r?\n/g;

const unquote = (raw: string): string => (raw.startsWith(QUOTE) ? raw.slice(1, -1).replaceAll('""', QUOTE) : raw).trim();

/** Excel in French locales writes ";": the header line decides. */
const separatorOf = (text: string): ';' | ',' => {
  const firstLine = text.split(LINE_BREAK, 1)[0] ?? '';
  return firstLine.split(';').length > firstLine.split(',').length ? ';' : ',';
};

type Walk = { records: CsvRow[]; cells: string[]; line: number; recordLine: number; expectedIndex: number; gap: boolean };

/**
 * A small RFC 4180 reader: quoted fields with escaped quotes and line
 * breaks, "," or ";", an optional BOM, CRLF or LF. Blank lines and lines
 * starting with "#" (template examples) are skipped. Line numbers are the
 * file's own, so errors point where staff can look.
 */
export const parseCsv = (input: string): CsvResult => {
  const text = input.startsWith(BOM) ? input.slice(BOM.length) : input;
  if (text.trim() === '') return { ok: false, error: 'The file is empty' };
  const walk = Array.from(text.matchAll(fieldPattern(separatorOf(text)))).reduce<Walk>(
    (state, match) => {
      const [whole, raw = '', terminator = ''] = match;
      const gap = state.gap || match.index !== state.expectedIndex;
      const cells = [...state.cells, unquote(raw)];
      const breaksInside = (raw.match(LINE_BREAK) ?? []).length;
      const ended = terminator !== ',' && terminator !== ';';
      const line = state.line + breaksInside + (terminator.includes('\n') ? 1 : 0);
      const next = { ...state, gap, line, expectedIndex: match.index + whole.length };
      return ended ? { ...next, records: [...state.records, { line: state.recordLine, cells }], cells: [], recordLine: line } : { ...next, cells };
    },
    { records: [], cells: [], line: 1, recordLine: 1, expectedIndex: 0, gap: false },
  );
  if (walk.gap || walk.expectedIndex < text.length) return { ok: false, error: 'A quoted value is not closed' };
  const meaningful = walk.records.filter((record) => record.cells.some((cell) => cell !== '') && !(record.cells[0] ?? '').startsWith(COMMENT));
  const [header, ...rows] = meaningful;
  if (!header) return { ok: false, error: 'The file is empty' };
  return { ok: true, table: { header: header.cells.map((cell) => cell.toLowerCase()), rows } };
};
