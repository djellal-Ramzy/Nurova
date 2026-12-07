import type { PublicPage } from '@nuvora/contracts';
import { parseMarkdown, type Block, type HeadingLevel, type Inline } from '@/lib/markdown';

/* Store pages are written as Markdown: "## Heading" starts a part of a
 * prose page, "### Question" starts an entry of the FAQ. Text before the first
 * such heading is the introduction. */

export type ProseSection = { title: string; blocks: Block[] };
export type ProseBody = { lead: Block[]; sections: ProseSection[] };
export type FaqItem = { question: string; answer: Block[]; answerText: string };
export type FaqBody = { intro: Block[]; items: FaqItem[] };

const inlinesText = (inlines: readonly Inline[]): string => inlines.map((inline) => inline.text).join('');

const blockText = (block: Block): string => {
  if (block.type === 'heading') return inlinesText(block.inlines);
  if (block.type === 'list') return block.items.map(inlinesText).join(' ');
  return block.lines.map(inlinesText).join(' ');
};

/** The words of some blocks with every mark removed, e.g. for a lead line or structured data. */
export const blocksText = (blocks: readonly Block[]): string => blocks.map(blockText).filter(Boolean).join(' ');

type Group = { title: string; blocks: Block[] };

/** Splits blocks at every heading of one level: what comes before, then one group per heading. */
const splitAt = (body: string, level: HeadingLevel): { before: Block[]; groups: Group[] } =>
  parseMarkdown(body).reduce<{ before: Block[]; groups: Group[] }>(
    (state, block) => {
      if (block.type === 'heading' && block.level === level) {
        return { ...state, groups: [...state.groups, { title: inlinesText(block.inlines), blocks: [] }] };
      }
      const current = state.groups.at(-1);
      if (!current) return { ...state, before: [...state.before, block] };
      return { ...state, groups: [...state.groups.slice(0, -1), { ...current, blocks: [...current.blocks, block] }] };
    },
    { before: [], groups: [] },
  );

/** A prose page (about, policies): the lead, then one section per "##". */
export const splitProse = (body: string): ProseBody => {
  const { before, groups } = splitAt(body, 'h2');
  return { lead: before, sections: groups };
};

/** The FAQ: an introduction, then one question per "###" with its answer. */
export const splitFaq = (body: string): FaqBody => {
  const { before, groups } = splitAt(body, 'h3');
  return {
    intro: before,
    items: groups.map(({ title, blocks }) => ({ question: title, answer: blocks, answerText: blocksText(blocks) })),
  };
};

type PageSeo = Pick<PublicPage, 'title' | 'seoTitle' | 'seoDescription'>;
type Fallback = { title: string; description: string };

/** Page metadata: the SEO fields first, then the page's own title, then the built-in copy. */
export const pageMetadata = (page: PageSeo | null, fallback: Fallback): Fallback => ({
  title: page?.seoTitle ?? page?.title ?? fallback.title,
  description: page?.seoDescription ?? fallback.description,
});

/**
 * The introduction as the one-line lead of the page band, when it is a single
 * plain paragraph; anything richer (several paragraphs, lists) stays in the body.
 */
export const leadLine = (blocks: readonly Block[]): string | undefined => {
  const [only, ...rest] = blocks;
  return only?.type === 'paragraph' && rest.length === 0 ? blockText(only) : undefined;
};
