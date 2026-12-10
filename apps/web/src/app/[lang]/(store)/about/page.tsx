import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { fetchPublicPage } from '@/features/content/content-api';
import { ContentProse } from '@/features/content/storefront/content-prose';
import { leadLine, pageMetadata, splitProse } from '@/features/content/storefront/page-body';
import { PageIntro } from '@/features/storefront/components/page-intro';
import { ProseSections } from '@/features/storefront/components/prose-sections';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { locale, t } = await resolveI18n(props);
  return pageMetadata(await fetchPublicPage('about', locale), { title: t.about.title, description: t.about.lead });
};

/** The published page from the back office, or the built-in copy while there is none in this language. */
export default async function AboutPage(props: LocaleParams): Promise<ReactNode> {
  const { locale, t } = await resolveI18n(props);
  const page = await fetchPublicPage('about', locale);
  if (page) {
    const { lead, sections } = splitProse(page.body);
    return (
      <>
        <PageIntro title={page.title} lead={leadLine(lead)} />
        <ContentProse lead={lead} sections={sections} />
      </>
    );
  }
  return (
    <>
      <PageIntro title={t.about.title} lead={t.about.lead} />
      <ProseSections sections={t.about.sections} />
    </>
  );
}
