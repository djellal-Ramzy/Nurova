import { cacheLife } from 'next/cache';
import type { ReactNode } from 'react';
import { CartSync } from '@/features/cart/components/cart-sync';
import { SiteFooter } from '@/features/storefront/components/site-footer';
import { SiteHeader } from '@/features/storefront/components/site-header';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

/** Cached so the footer stays part of the static shell; refreshed daily for the copyright year. */
const currentYear = async (): Promise<number> => {
  'use cache';
  cacheLife('days');
  return new Date().getFullYear();
};

type StoreLayoutProps = LocaleParams & { children: ReactNode };

export default async function StoreLayout(props: StoreLayoutProps): Promise<ReactNode> {
  const { locale, t } = await resolveI18n(props);
  const year = await currentYear();

  return (
    <div className="flex min-h-dvh flex-col">
      <CartSync />
      <SiteHeader locale={locale} t={t} />
      <main id="main" className="flex-1">
        {props.children}
      </main>
      <SiteFooter locale={locale} t={t} year={year} />
    </div>
  );
}
