import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { PageIntro } from '@/features/storefront/components/page-intro';
import { localizePath } from '@/i18n/config';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.faq.title, description: t.faq.lead };
};

// Every "<" so the JSON cannot close the <script> tag: "</script>" → "</script>"; "a > b" is unchanged.
// https://regex101.com/?flavor=javascript&regex=%3C&flags=g&testString=%3C%2Fscript%3E%0Aa%20%3E%20b
const SCRIPT_UNSAFE = /</g;

export default async function FaqPage(props: LocaleParams): Promise<ReactNode> {
  const { locale, t } = await resolveI18n(props);

  /** FAQPage structured data, built from the same copy that is rendered. */
  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    inLanguage: locale,
    mainEntity: t.faq.items.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(SCRIPT_UNSAFE, '\\u003c') }}
      />
      <PageIntro title={t.faq.title} lead={t.faq.lead} />
      <div className="mx-auto grid max-w-6xl gap-12 px-4 py-12 sm:px-6 lg:grid-cols-[1fr_18rem] lg:py-16">
        <Accordion className="max-w-[68ch]">
          {t.faq.items.map((item) => (
            <AccordionItem key={item.question} value={item.question}>
              <AccordionTrigger className="py-5 text-base">{item.question}</AccordionTrigger>
              <AccordionContent className="pb-5 text-base text-muted-foreground">{item.answer}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
        <aside className="h-fit rounded-2xl border bg-card p-5">
          <p className="text-sm text-muted-foreground">{t.home.helpBody}</p>
          <Link
            href={localizePath(locale, '/contact')}
            className="mt-3 inline-block text-sm font-semibold text-primary underline-offset-4 hover:underline"
          >
            {t.home.helpSecondary}
          </Link>
        </aside>
      </div>
    </>
  );
}
