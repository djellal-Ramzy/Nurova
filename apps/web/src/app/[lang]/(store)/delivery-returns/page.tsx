import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { fetchPublicPage } from '@/features/content/content-api';
import { ContentProse } from '@/features/content/storefront/content-prose';
import { leadLine, pageMetadata, splitProse } from '@/features/content/storefront/page-body';
import { PageIntro } from '@/features/storefront/components/page-intro';
import { ProseSections } from '@/features/storefront/components/prose-sections';
import { localizePath } from '@/i18n/config';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { locale, t } = await resolveI18n(props);
  return pageMetadata(await fetchPublicPage('delivery_returns', locale), {
    title: t.deliveryReturns.title,
    description: t.deliveryReturns.lead,
  });
};

/** The published page from the back office, or the built-in copy while there is none in this language. */
export default async function DeliveryReturnsPage(props: LocaleParams): Promise<ReactNode> {
  const { locale, t } = await resolveI18n(props);
  const page = await fetchPublicPage('delivery_returns', locale);
  const aside = (
    <div className="rounded-2xl border bg-card p-5">
      <p className="text-sm text-muted-foreground">{t.contact.faqPrompt}</p>
      <Link
        href={localizePath(locale, '/contact')}
        className="mt-3 inline-block text-sm font-semibold text-primary underline-offset-4 hover:underline"
      >
        {t.nav.contact}
      </Link>
    </div>
  );

  if (page) {
    const { lead, sections } = splitProse(page.body);
    return (
      <>
        <PageIntro title={page.title} lead={leadLine(lead)} />
        <ContentProse lead={lead} sections={sections} aside={aside} />
      </>
    );
  }
  return (
    <>
      <PageIntro title={t.deliveryReturns.title} lead={t.deliveryReturns.lead} />
      <ProseSections sections={t.deliveryReturns.sections} aside={aside} />
    </>
  );
}
