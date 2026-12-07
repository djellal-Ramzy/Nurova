import { PAGE_KEYS, PAGE_LIMITS } from '@nuvora/validation';
import { describe, expect, test } from 'vitest';
import { ar } from '@/i18n/dictionaries/ar';
import { en } from '@/i18n/dictionaries/en';
import { fr } from '@/i18n/dictionaries/fr';
import { parseMarkdown } from '@/lib/markdown';
import { defaultPageDraft } from './page-defaults';

const DICTIONARIES = { ar, fr, en } as const;
const LOCALES = ['ar', 'fr', 'en'] as const;

const headingCount = (body: string, level: 'h2' | 'h3'): number =>
  parseMarkdown(body).filter((block) => block.type === 'heading' && block.level === level).length;

const paragraphCount = (body: string): number => parseMarkdown(body).filter((block) => block.type === 'paragraph').length;

describe('defaultPageDraft', () => {
  test.each(LOCALES)('about draft has one ## per dictionary section in %s', (locale) => {
    const draft = defaultPageDraft('about', DICTIONARIES)[locale];
    expect(draft?.title).toBe(DICTIONARIES[locale].about.title);
    expect(headingCount(draft?.body ?? '', 'h2')).toBe(DICTIONARIES[locale].about.sections.length);
  });

  test.each(LOCALES)('faq draft has one ### per item in %s', (locale) => {
    const body = defaultPageDraft('faq', DICTIONARIES)[locale]?.body ?? '';
    expect(headingCount(body, 'h3')).toBe(DICTIONARIES[locale].faq.items.length);
    expect(headingCount(body, 'h2')).toBe(0);
  });

  test.each(LOCALES)('draft text round-trips through parseMarkdown without losing paragraphs in %s', (locale) => {
    const { terms } = DICTIONARIES[locale];
    const draft = defaultPageDraft('terms', DICTIONARIES)[locale];
    // The lead becomes the introduction paragraph, then every section paragraph follows its heading.
    const expected = 1 + terms.sections.reduce((total, section) => total + section.paragraphs.length, 0);
    expect(paragraphCount(draft?.body ?? '')).toBe(expected);
  });

  test('contact draft is its lead', () => {
    expect(defaultPageDraft('contact', DICTIONARIES).fr?.body).toBe(fr.contact.lead);
  });

  test('every draft fits the page limits', () => {
    PAGE_KEYS.forEach((key) => {
      LOCALES.forEach((locale) => {
        const draft = defaultPageDraft(key, DICTIONARIES)[locale];
        expect(draft?.title.length).toBeLessThanOrEqual(PAGE_LIMITS.title);
        expect(draft?.body.length).toBeLessThanOrEqual(PAGE_LIMITS.body);
        expect(draft?.seoDescription?.length ?? 0).toBeLessThanOrEqual(PAGE_LIMITS.seoDescription);
      });
    });
  });
});
