import type { AdminPage } from '@nuvora/contracts';
import { PAGE_LIMITS } from '@nuvora/validation';
import { describe, expect, test } from 'vitest';
import { canPublish, draftIssues, emptyTranslation, toPageDraft, toSaveInput, type PageDraft } from './page-draft';

const UNSAVED: AdminPage = { key: 'about', isActive: false, translations: {}, updatedAt: null };
const DEFAULTS: AdminPage['translations'] = { ar: { title: 'من نحن', body: 'نص', seoDescription: 'وصف' } };

const draftWith = (patch: Partial<PageDraft['translations']>, isActive = true): PageDraft => ({
  isActive,
  translations: { ar: emptyTranslation(), fr: emptyTranslation(), en: emptyTranslation(), ...patch },
});

describe('page draft', () => {
  test('an unsaved page opens on the built-in copy, a saved one on its own text', () => {
    expect(toPageDraft(UNSAVED, DEFAULTS).translations.ar.title).toBe('من نحن');
    const saved: AdminPage = { ...UNSAVED, updatedAt: '2026-12-01T00:00:00.000Z', translations: { ar: { title: 'محفوظ', body: 'ب' } } };
    expect(toPageDraft(saved, DEFAULTS).translations.ar.title).toBe('محفوظ');
  });

  test('a language with some text needs a title and a body; an empty one is fine', () => {
    const issues = draftIssues(draftWith({ ar: { ...emptyTranslation(), title: 'عنوان', body: 'نص' }, fr: { ...emptyTranslation(), title: 'Titre' } }));
    expect(issues.fr?.body).toEqual({ kind: 'required' });
    expect(issues.ar).toBeUndefined();
    expect(issues.en).toBeUndefined();
  });

  test('flags fields over their limit', () => {
    const long = 'x'.repeat(PAGE_LIMITS.seoTitle + 1);
    const issues = draftIssues(draftWith({ ar: { ...emptyTranslation(), title: 'ع', body: 'ن', seoTitle: long } }));
    expect(issues.ar?.seoTitle).toEqual({ kind: 'tooLong', max: PAGE_LIMITS.seoTitle });
  });

  test('saving leaves out empty languages and never publishes without Arabic', () => {
    const input = toSaveInput(draftWith({ fr: { ...emptyTranslation(), title: 'Titre', body: 'Texte' } }));
    expect(Object.keys(input.translations)).toEqual(['fr']);
    expect(input.isActive).toBe(false);
    expect(canPublish(draftWith({ ar: { ...emptyTranslation(), title: 'ع', body: 'ن' } }))).toBe(true);
  });
});
