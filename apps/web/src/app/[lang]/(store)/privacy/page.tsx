import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { PageIntro } from '@/features/storefront/components/page-intro';
import { ProseSections } from '@/features/storefront/components/prose-sections';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.privacy.title, description: t.privacy.lead };
};

export default async function PrivacyPage(props: LocaleParams): Promise<ReactNode> {
  const { t } = await resolveI18n(props);
  return (
    <>
      <PageIntro title={t.privacy.title} lead={t.privacy.lead} />
      <ProseSections sections={t.privacy.sections} />
    </>
  );
}
