import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { PageIntro } from '@/features/storefront/components/page-intro';
import { ProseSections } from '@/features/storefront/components/prose-sections';
import { localizePath } from '@/i18n/config';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.deliveryReturns.title, description: t.deliveryReturns.lead };
};

export default async function DeliveryReturnsPage(props: LocaleParams): Promise<ReactNode> {
  const { locale, t } = await resolveI18n(props);
  return (
    <>
      <PageIntro title={t.deliveryReturns.title} lead={t.deliveryReturns.lead} />
      <ProseSections
        sections={t.deliveryReturns.sections}
        aside={
          <div className="rounded-2xl border bg-card p-5">
            <p className="text-sm text-muted-foreground">{t.contact.faqPrompt}</p>
            <Link
              href={localizePath(locale, '/contact')}
              className="mt-3 inline-block text-sm font-semibold text-primary underline-offset-4 hover:underline"
            >
              {t.nav.contact}
            </Link>
          </div>
        }
      />
    </>
  );
}
