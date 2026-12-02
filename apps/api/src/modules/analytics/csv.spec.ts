import { toCsv } from './csv.js';

const BOM = '﻿';
const HALF = 0.5;

describe('toCsv', () => {
  it('starts with a BOM and ends lines with CRLF', () => {
    expect(toCsv(['a', 'b'], [['1', 'x']])).toBe(`${BOM}a,b\r\n1,x\r\n`);
  });

  it('doubles quotes and quotes fields with commas, quotes or line breaks', () => {
    expect(toCsv(['name'], [['Amina, "la grande"'], ['ligne\nsuivante']])).toBe(`${BOM}name\r\n"Amina, ""la grande"""\r\n"ligne\nsuivante"\r\n`);
  });

  it('neutralises spreadsheet formulas (= + - @)', () => {
    expect(toCsv(['v'], [['=SUM(A1)'], ['+213'], ['-5'], ['@cmd']])).toBe(`${BOM}v\r\n'=SUM(A1)\r\n'+213\r\n'-5\r\n'@cmd\r\n`);
  });

  it('numbers as they are, null as empty', () => {
    expect(toCsv(['n', 'empty'], [[HALF, null]])).toBe(`${BOM}n,empty\r\n0.5,\r\n`);
  });
});
