import { groupOptions, splitOptions } from './catalog-filters.js';

describe('catalog filters', () => {
  it('splitOptions splits each "name:value" at its first colon, text untouched', () =>
    expect(splitOptions(['Size:M', 'Ratio:1:2 '])).toEqual({ names: ['Size', 'Ratio'], values: ['M', '1:2 '] }));

  it('groupOptions groups keyed pairs by name and dedupes, without normalising them again', () =>
    expect(
      groupOptions([
        ['size', 'm'],
        ['size', 'm'],
        ['color', 'Écru'],
        ['color', 'white '],
      ]),
    ).toEqual(
      new Map([
        ['size', ['m']],
        ['color', ['Écru', 'white ']],
      ]),
    ));
});
