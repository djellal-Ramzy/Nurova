'use client';

import { CompassIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { StatusScreen } from '@/components/feedback/status-screen';
import { buttonVariants } from '@/components/ui/button';
import { localizePath } from '@/i18n/config';
import { useI18n } from '@/i18n/i18n-provider';

export default function NotFound(): ReactNode {
  const { locale, t } = useI18n();
  return (
    <main id="main" className="mx-auto max-w-6xl px-4">
      <StatusScreen icon={CompassIcon} title={t.notFound.title} body={t.notFound.body}>
        <Link href={localizePath(locale, '/')} className={buttonVariants({ size: 'lg' })}>
          {t.common.backToHome}
        </Link>
      </StatusScreen>
    </main>
  );
}
