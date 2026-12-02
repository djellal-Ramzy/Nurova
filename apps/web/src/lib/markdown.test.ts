import { describe, expect, test } from 'vitest';
import { parseMarkdown } from './markdown';

describe('product description markdown', () => {
  test('headings, paragraphs and lists', () => {
    expect(parseMarkdown('## Matière\nCoton léger.\nTrès doux.\n\n- un\n- deux\n\n1. premier\n2. second')).toEqual([
      { type: 'heading', level: 'h2', inlines: [{ type: 'text', text: 'Matière' }] },
      { type: 'paragraph', lines: [[{ type: 'text', text: 'Coton léger.' }], [{ type: 'text', text: 'Très doux.' }]] },
      { type: 'list', ordered: false, items: [[{ type: 'text', text: 'un' }], [{ type: 'text', text: 'deux' }]] },
      { type: 'list', ordered: true, items: [[{ type: 'text', text: 'premier' }], [{ type: 'text', text: 'second' }]] },
    ]);
  });

  test('bold, italic and safe links', () => {
    expect(parseMarkdown('**gras** et *italique* [site](https://nuvora.dz)')).toEqual([
      {
        type: 'paragraph',
        lines: [
          [
            { type: 'strong', text: 'gras' },
            { type: 'text', text: ' et ' },
            { type: 'em', text: 'italique' },
            { type: 'text', text: ' ' },
            { type: 'link', text: 'site', href: 'https://nuvora.dz' },
          ],
        ],
      },
    ]);
  });

  test('never produces markup from HTML or unsafe links', () => {
    const blocks = parseMarkdown('<script>alert(1)</script> [x](javascript:alert(1))');
    const inlines = blocks.flatMap((block) => (block.type === 'paragraph' ? block.lines.flat() : []));
    // Only text comes out: the tag stays literal words and the javascript: link loses its target.
    expect(inlines.every((inline) => inline.type === 'text')).toBe(true);
    expect(inlines.map((inline) => inline.text).join('')).toContain('<script>alert(1)</script>');
  });
});
