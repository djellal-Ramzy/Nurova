import type { AdminPage, PageTranslationInput } from '@nuvora/contracts';
import { CONTENT_LOCALES, PAGE_LIMITS, type ContentLocale, type PageKey } from '@nuvora/validation';
import type { Dictionary } from '@/i18n/dictionaries';

type ProseCopy = { title: string; lead: string; sections: readonly { title: string; paragraphs: readonly string[] }[] };

const BLOCK_GAP = '\n\n';

/** "## Title" then its paragraphs, each block separated by a blank line. */
const proseBody = ({ lead, sections }: ProseCopy): string =>
  [lead, ...sections.flatMap((section) => [`## ${section.title}`, ...section.paragraphs])].join(BLOCK_GAP);

const faqBody = ({ lead, items }: Dictionary['faq']): string =>
  [lead, ...items.flatMap((item) => [`### ${item.question}`, item.answer])].join(BLOCK_GAP);

const draftFor = (title: string, body: string, lead: string): PageTranslationInput => ({
  title: title.slice(0, PAGE_LIMITS.title),
  body: body.slice(0, PAGE_LIMITS.body),
  seoDescription: lead.slice(0, PAGE_LIMITS.seoDescription),
});

const DRAFTS: Readonly<Record<PageKey, (copy: Dictionary) => PageTranslationInput>> = {
  about: (copy) => draftFor(copy.about.title, proseBody(copy.about), copy.about.lead),
  delivery_returns: (copy) => draftFor(copy.deliveryReturns.title, proseBody(copy.deliveryReturns), copy.deliveryReturns.lead),
  privacy: (copy) => draftFor(copy.privacy.title, proseBody(copy.privacy), copy.privacy.lead),
  terms: (copy) => draftFor(copy.terms.title, proseBody(copy.terms), copy.terms.lead),
  faq: (copy) => draftFor(copy.faq.title, faqBody(copy.faq), copy.faq.lead),
  // The contact channels stay as they are; only the introduction is editable.
  contact: (copy) => draftFor(copy.contact.title, copy.contact.lead, copy.contact.lead),
};

/**
 * The page's built-in copy written as Markdown in every language, so an
 * unsaved page opens with what the store shows today instead of a blank form.
 */
export const defaultPageDraft = (
  key: PageKey,
  dictionaries: Readonly<Record<ContentLocale, Dictionary>>,
): AdminPage['translations'] =>
  Object.fromEntries(CONTENT_LOCALES.map((locale) => [locale, DRAFTS[key](dictionaries[locale])]));
