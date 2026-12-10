import type { AdminPage, PageTranslationInput } from '@nuvora/contracts';
import { CONTENT_LOCALES, PAGE_LIMITS, type ContentLocale } from '@nuvora/validation';
import type { SavePageInput } from '../api';

export type PageField = keyof typeof PAGE_LIMITS;
export const PAGE_FIELDS: readonly PageField[] = ['title', 'body', 'seoTitle', 'seoDescription'];

/** What the editor holds per language: every field a string, empty when unset. */
export type TranslationDraft = Record<PageField, string>;
export type PageDraft = { isActive: boolean; translations: Record<ContentLocale, TranslationDraft> };

export type FieldIssue = { kind: 'required' } | { kind: 'tooLong'; max: number };
export type DraftIssues = Partial<Record<ContentLocale, Partial<Record<PageField, FieldIssue>>>>;

const EMPTY_TRANSLATION: TranslationDraft = { title: '', body: '', seoTitle: '', seoDescription: '' };
const REQUIRED_FIELDS: readonly PageField[] = ['title', 'body'];

const toTranslationDraft = (input: PageTranslationInput | undefined): TranslationDraft => ({
  title: input?.title ?? '',
  body: input?.body ?? '',
  seoTitle: input?.seoTitle ?? '',
  seoDescription: input?.seoDescription ?? '',
});

/**
 * The editor's starting point: the saved page, or the built-in copy when the
 * page has never been saved (it is then not published until someone says so).
 */
export const toPageDraft = (page: AdminPage, defaults: AdminPage['translations']): PageDraft => {
  const source = page.updatedAt === null ? defaults : page.translations;
  return {
    isActive: page.isActive,
    translations: Object.fromEntries(CONTENT_LOCALES.map((locale) => [locale, toTranslationDraft(source[locale])])) as PageDraft['translations'],
  };
};

const hasText = (fields: TranslationDraft): boolean => PAGE_FIELDS.some((field) => fields[field].trim() !== '');

/** Arabic is filled enough to publish: a title and a body. */
export const canPublish = (draft: PageDraft): boolean =>
  REQUIRED_FIELDS.every((field) => draft.translations.ar[field].trim() !== '');

const fieldIssue = (fields: TranslationDraft, field: PageField): FieldIssue | null => {
  const value = fields[field].trim();
  if (REQUIRED_FIELDS.includes(field) && value === '') return { kind: 'required' };
  if (value.length > PAGE_LIMITS[field]) return { kind: 'tooLong', max: PAGE_LIMITS[field] };
  return null;
};

/** A language left entirely empty is simply not saved; one that has any text needs a title and a body. */
export const draftIssues = (draft: PageDraft): DraftIssues =>
  Object.fromEntries(
    CONTENT_LOCALES.flatMap((locale) => {
      const fields = draft.translations[locale];
      if (!hasText(fields)) return [];
      const issues = Object.fromEntries(
        PAGE_FIELDS.flatMap((field) => {
          const issue = fieldIssue(fields, field);
          return issue ? [[field, issue]] : [];
        }),
      );
      return Object.keys(issues).length > 0 ? [[locale, issues]] : [];
    }),
  );

export const hasIssues = (issues: DraftIssues): boolean => Object.keys(issues).length > 0;

const toTranslationInput = (fields: TranslationDraft): PageTranslationInput => {
  const seoTitle = fields.seoTitle.trim();
  const seoDescription = fields.seoDescription.trim();
  return {
    title: fields.title.trim(),
    body: fields.body.trim(),
    ...(seoTitle ? { seoTitle } : {}),
    ...(seoDescription ? { seoDescription } : {}),
  };
};

/** The PUT body: languages without text are left out (the API then removes them). */
export const toSaveInput = (draft: PageDraft): SavePageInput => ({
  isActive: draft.isActive && canPublish(draft),
  translations: Object.fromEntries(
    CONTENT_LOCALES.filter((locale) => hasText(draft.translations[locale])).map((locale) => [locale, toTranslationInput(draft.translations[locale])]),
  ),
});

export const isDraftDirty = (draft: PageDraft, saved: PageDraft): boolean => JSON.stringify(draft) !== JSON.stringify(saved);

export const emptyTranslation = (): TranslationDraft => ({ ...EMPTY_TRANSLATION });
