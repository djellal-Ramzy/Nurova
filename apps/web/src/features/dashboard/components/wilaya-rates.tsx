'use client';

import type { DashboardOverview } from '@nuvora/contracts';
import type { ReactNode } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatRate } from '@/features/analytics/format';
import { fill, formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { cn } from '@/lib/utils';

const PERCENT = 100;
const SHOWN = 8;

/** Wilayas worst first (the API ranks them); under the store's average in red, with the words too. */
export const WilayaRates = ({ wilayas }: { wilayas: DashboardOverview['wilayas'] }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.dashboard.wilayas;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
      </CardHeader>
      <CardContent>
        {wilayas.length === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">{copy.empty}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {wilayas.slice(0, SHOWN).map((wilaya) => (
              <li key={wilaya.wilayaId} className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="truncate font-medium">{wilaya.name}</span>
                  <span className={cn('tabular-nums', wilaya.belowAverage ? 'font-semibold text-destructive' : 'text-foreground', wilaya.deliveryRate === null && 'text-muted-foreground')}>
                    {formatRate(locale, wilaya.deliveryRate)}
                  </span>
                </div>
                {wilaya.deliveryRate === null ? null : (
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                    <div className={cn('h-full rounded-full', wilaya.belowAverage ? 'bg-destructive' : 'bg-foreground/60')} style={{ width: `${wilaya.deliveryRate * PERCENT}%` }} />
                  </div>
                )}
                <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                  <span className="tabular-nums">{fill(copy.placed, { count: formatNumber(locale, wilaya.placed) })}</span>
                  {wilaya.belowAverage ? <span className="font-medium text-destructive">{copy.belowAverage}</span> : null}
                  {wilaya.deliveryRate === null ? <span>{copy.notEnough}</span> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
};
