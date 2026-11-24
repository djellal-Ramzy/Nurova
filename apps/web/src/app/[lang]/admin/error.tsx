'use client';

import { TriangleAlertIcon } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { StatusScreen } from '@/components/feedback/status-screen';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/i18n-provider';

type ErrorBoundaryProps = { error: unknown; retry: () => void };

export default function AdminError({ error, retry }: ErrorBoundaryProps): ReactNode {
  const { t } = useI18n();

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <StatusScreen icon={TriangleAlertIcon} title={t.errorPage.title} body={t.errorPage.body}>
      <Button onClick={retry}>{t.common.retry}</Button>
    </StatusScreen>
  );
}
