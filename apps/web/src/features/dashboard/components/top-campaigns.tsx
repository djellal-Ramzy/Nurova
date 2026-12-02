'use client';

import type { DashboardOverview } from '@nuvora/contracts';
import type { ReactNode } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatMoney, formatRate } from '@/features/analytics/format';
import { fill, formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';

/** The API's label for orders with no campaign data. */
const DIRECT = 'direct';

/** Last-touch source and campaign of the period's orders, by delivered money. */
export const TopCampaigns = ({ campaigns }: { campaigns: DashboardOverview['campaigns'] }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.dashboard.campaigns;
  const deliveryLabel = t.admin.dashboard.pipeline.deliveryRate;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
      </CardHeader>
      <CardContent>
        {campaigns.length === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">{copy.empty}</p>
        ) : (
          <ul className="flex flex-col divide-y">
            {campaigns.map((campaign) => (
              <li key={`${campaign.source}/${campaign.campaign ?? ''}`} className="flex items-start justify-between gap-3 py-2.5 first:pt-0">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{campaign.source === DIRECT && !campaign.campaign ? copy.direct : campaign.source}</p>
                  {campaign.campaign ? <p className="truncate text-xs text-muted-foreground">{campaign.campaign}</p> : null}
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {fill(copy.orders, { count: formatNumber(locale, campaign.orders) })} · {deliveryLabel} {formatRate(locale, campaign.deliveryRate)}
                  </p>
                </div>
                <span className="text-sm font-semibold whitespace-nowrap tabular-nums">{formatMoney(locale, campaign.deliveredMoney)}</span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
};
