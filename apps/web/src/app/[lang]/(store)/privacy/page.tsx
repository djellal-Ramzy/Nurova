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
  return pageMetadata(await fetchPublicPage('privacy', locale), { title: t.privacy.title, description: t.privacy.lead });
};

/** The published page from the back office, or the built-in copy while there is none in this language. */
export default async function PrivacyPage(props: LocaleParams): Promise<ReactNode> {
  const { locale, t } = await resolveI18n(props);
  const page = await fetchPublicPage('privacy', locale);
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
      <PageIntro title={t.privacy.title} lead={t.privacy.lead} />
      <ProseSections sections={t.privacy.sections} />
    </>
  );
}
