import { describe, expect, test } from 'vitest';
import { blocksText, leadLine, pageMetadata, splitFaq, splitProse } from './page-body';

describe('splitProse', () => {
  test('splitProse puts text before the first ## in lead', () => {
    const { lead, sections } = splitProse('Intro one.\n\nIntro two.\n\n## First\n\nBody **one**.\n\n## Second\n\n- a\n- b');
    expect(blocksText(lead)).toBe('Intro one. Intro two.');
    expect(sections.map((section) => section.title)).toEqual(['First', 'Second']);
    expect(blocksText(sections[0]?.blocks ?? [])).toBe('Body one.');
    expect(sections[1]?.blocks[0]?.type).toBe('list');
  });

  test('a body without ## is all lead and no sections', () => {
    expect(splitProse('Only text.')).toEqual({ lead: [expect.objectContaining({ type: 'paragraph' })], sections: [] });
  });

  test('a ### stays inside its section', () => {
    const { sections } = splitProse('## Part\n\n### Detail\n\nText');
    expect(sections).toHaveLength(1);
    expect(sections[0]?.blocks.map((block) => block.type)).toEqual(['heading', 'paragraph']);
  });

  test('an empty body yields nothing', () => {
    expect(splitProse('')).toEqual({ lead: [], sections: [] });
  });
});

describe('splitFaq', () => {
  test('splitFaq with no ### returns intro only and zero items', () => {
    const { intro, items } = splitFaq('Just an introduction.\n\nAnd more.');
    expect(items).toEqual([]);
    expect(blocksText(intro)).toBe('Just an introduction. And more.');
  });

  test('text before the first ### is the intro; each ### starts a question', () => {
    const { intro, items } = splitFaq('Intro.\n\n### First?\n\nYes.\n\n### Second?\n\nNo.\n\nReally.');
    expect(blocksText(intro)).toBe('Intro.');
    expect(items.map((item) => item.question)).toEqual(['First?', 'Second?']);
    expect(blocksText(items[1]?.answer ?? [])).toBe('No. Really.');
  });

  test('splitFaq answerText is plain text for structured data', () => {
    const [item] = splitFaq('### Delivery?\n\nWe deliver **everywhere**, see [the map](https://nuvora.dz/map).\n\n- fast\n- cheap').items;
    expect(item?.answerText).toBe('We deliver everywhere, see the map. fast cheap');
  });
});

describe('pageMetadata', () => {
  const fallback = { title: 'About', description: 'Built-in lead' };

  test('prefers the SEO fields, then the page title, then the dictionary', () => {
    expect(pageMetadata({ title: 'T', seoTitle: 'S', seoDescription: 'D' }, fallback)).toEqual({ title: 'S', description: 'D' });
    expect(pageMetadata({ title: 'T', seoTitle: null, seoDescription: null }, fallback)).toEqual({ title: 'T', description: 'Built-in lead' });
    expect(pageMetadata(null, fallback)).toEqual(fallback);
  });
});

describe('leadLine', () => {
  test('a single paragraph becomes the band lead; anything richer stays in the body', () => {
    expect(leadLine(splitProse('One line.\n\n## A').lead)).toBe('One line.');
    expect(leadLine(splitProse('One.\n\nTwo.').lead)).toBeUndefined();
    expect(leadLine([])).toBeUndefined();
  });
});
