import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { PageIntro } from '@/features/storefront/components/page-intro';
import { ProseSections } from '@/features/storefront/components/prose-sections';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.terms.title, description: t.terms.lead };
};

export default async function TermsPage(props: LocaleParams): Promise<ReactNode> {
  const { t } = await resolveI18n(props);
  return (
    <>
      <PageIntro title={t.terms.title} lead={t.terms.lead} />
      <ProseSections sections={t.terms.sections} />
    </>
  );
}
