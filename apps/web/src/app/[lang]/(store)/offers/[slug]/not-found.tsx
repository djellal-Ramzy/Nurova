'use client';

import { TicketPercentIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { StatusScreen } from '@/components/feedback/status-screen';
import { buttonVariants } from '@/components/ui/button';
import { localizePath } from '@/i18n/config';
import { useI18n } from '@/i18n/i18n-provider';

/** An unknown, ended or stopped offer: still a 404 so search engines drop it, but it points to the shop. */
export default function OfferNotFound(): ReactNode {
  const { locale, t } = useI18n();
  return (
    <main id="main" className="mx-auto max-w-6xl px-4">
      <StatusScreen icon={TicketPercentIcon} title={t.shop.offerEnded} body={t.shop.offerEndedBody}>
        <Link href={localizePath(locale, '/shop')} className={buttonVariants({ size: 'lg' })}>
          {t.shop.toShop}
        </Link>
      </StatusScreen>
    </main>
  );
}
