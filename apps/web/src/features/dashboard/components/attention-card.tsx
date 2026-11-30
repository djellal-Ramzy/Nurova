'use client';

import { useQuery } from '@tanstack/react-query';
import { CheckCircle2Icon, ChevronRightIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { analyticsApi, analyticsKeys } from '@/features/analytics/api';
import { localizePath } from '@/i18n/config';
import { formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { cn } from '@/lib/utils';
import { attentionItems, type AttentionItem } from '../model';

/** Counts change as staff work; refreshed every minute like the rest of the dashboard. */
const STALE_MS = 60_000;
const SKELETON_ROWS = 3;

const AttentionList = ({ items }: { items: readonly AttentionItem[] }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.dashboard.attention;
  const nothingWaiting = items.every((item) => item.count === 0);
  return (
    <>
      {nothingWaiting ? (
        <p className="mb-3 flex items-center gap-2 text-sm text-muted-foreground">
          <CheckCircle2Icon aria-hidden className="size-4 text-success" />
          {copy.allClear}
        </p>
      ) : null}
      <ul className="-mx-2 flex flex-col">
        {items.map((item) => (
          <li key={item.key}>
            <Link
              href={localizePath(locale, `/admin${item.href}`)}
              className="group flex items-center gap-3 rounded-md px-2 py-2 transition-colors duration-150 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span className={cn('min-w-10 font-[family-name:var(--font-display)] text-xl font-semibold tabular-nums', item.count === 0 && 'text-muted-foreground')}>
                {formatNumber(locale, item.count)}
              </span>
              <span className={cn('flex-1 text-sm', item.count === 0 && 'text-muted-foreground')}>{copy[item.key]}</span>
              <ChevronRightIcon aria-hidden className="size-4 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
};

/** What waits for the viewer right now, whatever the period; each row opens the screen that handles it. */
export const AttentionCard = (): ReactNode => {
  const { t } = useI18n();
  const attention = useQuery({ queryKey: analyticsKeys.attention, queryFn: analyticsApi.attention, staleTime: STALE_MS });
  const items = attention.data ? attentionItems(attention.data) : [];

  if (attention.isSuccess && items.length === 0) return null;

  const body = (): ReactNode => {
    if (attention.isPending) {
      return (
        <div className="flex flex-col gap-3">
          {Array.from({ length: SKELETON_ROWS }, (_, index) => (
            <Skeleton key={index} className="h-10 w-full" />
          ))}
        </div>
      );
    }
    if (attention.isError) return <p className="text-sm text-muted-foreground">{t.admin.dashboard.error}</p>;
    return <AttentionList items={items} />;
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t.admin.dashboard.attention.title}</CardTitle>
      </CardHeader>
      <CardContent>{body()}</CardContent>
    </Card>
  );
};
