import { groupOptions, optionKey } from './catalog-filters.js';

describe('catalog filters', () => {
  it('optionKey trims and lowercases', () => expect(optionKey('  Size ')).toBe('size'));

  it('groupOptions groups values by key and dedupes', () =>
    expect(groupOptions(['Size:M', 'size:m ', 'Color:Black'])).toEqual(
      new Map([
        ['size', ['m']],
        ['color', ['black']],
      ]),
    ));
});
