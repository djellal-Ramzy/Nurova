import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Reveal } from '@/components/motion/reveal';
import { MarkdownBlocks } from '@/components/shared/markdown-view';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { fetchPublicPage } from '@/features/content/content-api';
import { leadLine, pageMetadata, splitFaq } from '@/features/content/storefront/page-body';
import { PageIntro } from '@/features/storefront/components/page-intro';
import { localizePath } from '@/i18n/config';
import { resolveI18n, type LocaleParams } from '@/i18n/server';
import type { Block } from '@/lib/markdown';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { locale, t } = await resolveI18n(props);
  return pageMetadata(await fetchPublicPage('faq', locale), { title: t.faq.title, description: t.faq.lead });
};

// Every "<" so the JSON cannot close the <script> tag: "</script>" → "</script>"; "a > b" is unchanged.
// https://regex101.com/?flavor=javascript&regex=%3C&flags=g&testString=%3C%2Fscript%3E%0Aa%20%3E%20b
const SCRIPT_UNSAFE = /</g;

/** One question as rendered (`answer`) and as plain text for structured data (`answerText`). */
type Entry = { question: string; answer: ReactNode; answerText: string };

type FaqViewProps = {
  locale: string;
  title: string;
  lead: string | undefined;
  /** An introduction too rich for the page band, shown above the questions. */
  intro: readonly Block[];
  entries: readonly Entry[];
  aside: ReactNode;
};

const FaqView = ({ locale, title, lead, intro, entries, aside }: FaqViewProps): ReactNode => {
  /** FAQPage structured data, built from the same copy that is rendered; omitted without questions. */
  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    inLanguage: locale,
    mainEntity: entries.map((entry) => ({
      '@type': 'Question',
      name: entry.question,
      acceptedAnswer: { '@type': 'Answer', text: entry.answerText },
    })),
  };

  return (
    <>
      {entries.length > 0 ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(SCRIPT_UNSAFE, '\u003c') }}
        />
      ) : null}
      <PageIntro title={title} lead={lead} />
      <div className="mx-auto grid max-w-6xl gap-12 px-4 py-12 sm:px-6 lg:grid-cols-[1fr_18rem] lg:py-16">
        <div className="flex max-w-[68ch] flex-col gap-8">
          {intro.length > 0 ? (
            <Reveal>
              <MarkdownBlocks blocks={intro} className="text-muted-foreground" />
            </Reveal>
          ) : null}
          {entries.length > 0 ? (
            <Accordion>
              {entries.map((entry, index) => (
                // Questions may repeat while being written; the position keeps keys unique.
                <AccordionItem key={`${index}-${entry.question}`} value={`${index}`}>
                  <AccordionTrigger className="py-5 text-base">{entry.question}</AccordionTrigger>
                  <AccordionContent className="pb-5 text-base text-muted-foreground">{entry.answer}</AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          ) : null}
        </div>
        {aside}
      </div>
    </>
  );
};

/** The published FAQ from the back office ("### Question" per entry), or the built-in one. */
export default async function FaqPage(props: LocaleParams): Promise<ReactNode> {
  const { locale, t } = await resolveI18n(props);
  const page = await fetchPublicPage('faq', locale);
  const aside = (
    <aside className="h-fit rounded-2xl border bg-card p-5">
      <p className="text-sm text-muted-foreground">{t.home.helpBody}</p>
      <Link
        href={localizePath(locale, '/contact')}
        className="mt-3 inline-block text-sm font-semibold text-primary underline-offset-4 hover:underline"
      >
        {t.home.helpSecondary}
      </Link>
    </aside>
  );

  if (page) {
    const { intro, items } = splitFaq(page.body);
    const lead = leadLine(intro);
    return (
      <FaqView
        locale={locale}
        title={page.title}
        lead={lead}
        intro={lead === undefined ? intro : []}
        entries={items.map((item) => ({ question: item.question, answer: <MarkdownBlocks blocks={item.answer} />, answerText: item.answerText }))}
        aside={aside}
      />
    );
  }
  return (
    <FaqView
      locale={locale}
      title={t.faq.title}
      lead={t.faq.lead}
      intro={[]}
      entries={t.faq.items.map((item) => ({ question: item.question, answer: item.answer, answerText: item.answer }))}
      aside={aside}
    />
  );
}
