'use client';

import { TriangleAlertIcon } from 'lucide-react';
import Link from 'next/link';
import { useEffect, type ReactNode } from 'react';
import { StatusScreen } from '@/components/feedback/status-screen';
import { Button, buttonVariants } from '@/components/ui/button';
import { localizePath } from '@/i18n/config';
import { useI18n } from '@/i18n/i18n-provider';

type ErrorBoundaryProps = { error: unknown; retry: () => void };

export default function LocaleError({ error, retry }: ErrorBoundaryProps): ReactNode {
  const { locale, t } = useI18n();

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main id="main" className="mx-auto max-w-6xl px-4">
      <StatusScreen icon={TriangleAlertIcon} title={t.errorPage.title} body={t.errorPage.body}>
        <Button size="lg" onClick={retry}>
          {t.common.retry}
        </Button>
        <Link href={localizePath(locale, '/')} className={buttonVariants({ variant: 'outline', size: 'lg' })}>
          {t.common.backToHome}
        </Link>
      </StatusScreen>
    </main>
  );
}
