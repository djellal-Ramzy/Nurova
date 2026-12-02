'use client';

import { RefreshCwIcon, TriangleAlertIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';

type QueryErrorProps = { error: unknown; onRetry: () => void };

/** Inline failure for a data region, with the API's reason and a retry. */
export const QueryError = ({ error, onRetry }: QueryErrorProps): ReactNode => {
  const { t } = useI18n();
  return (
    <Alert variant="destructive">
      <TriangleAlertIcon aria-hidden />
      <AlertTitle>{t.admin.loadError.title}</AlertTitle>
      <AlertDescription>{errorMessage(error, t.errors)}</AlertDescription>
      <AlertAction>
        <Button size="sm" variant="outline" onClick={onRetry}>
          <RefreshCwIcon data-icon="inline-start" />
          {t.common.retry}
        </Button>
      </AlertAction>
    </Alert>
  );
};
