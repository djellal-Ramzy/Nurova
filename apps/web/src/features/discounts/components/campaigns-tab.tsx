'use client';

import type { CampaignListItem } from '@nuvora/contracts';
import { ExternalLinkIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { StatusBadge } from '@/components/feedback/status-badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatMoney } from '@/features/analytics/format';
import { localizePath } from '@/i18n/config';
import { formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { STATUS_TONE } from '../discount-form';
import { periodLabel, valueLabel } from './shared';

/** The campaigns list: value per item, what it covers, status, period, items sold and sales, and a link to its page. */
export const CampaignsTable = ({ items, onOpen }: { items: readonly CampaignListItem[]; onOpen: (id: string) => void }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.discounts;
  const columns = copy.campaigns.columns;
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <Table>
        <TableHeader className="bg-muted/50">
          <TableRow className="hover:bg-transparent">
            <TableHead>{columns.campaign}</TableHead>
            <TableHead>{columns.value}</TableHead>
            <TableHead className="hidden sm:table-cell">{columns.target}</TableHead>
            <TableHead>{columns.status}</TableHead>
            <TableHead className="hidden lg:table-cell">{columns.period}</TableHead>
            <TableHead className="hidden text-end md:table-cell">{columns.units}</TableHead>
            <TableHead className="hidden text-end md:table-cell">{columns.sales}</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => (
            <TableRow key={item.id}>
              <TableCell className="py-3">
                <button type="button" className="flex flex-col items-start gap-0.5 text-start" onClick={() => onOpen(item.id)}>
                  <span className="font-medium underline-offset-4 hover:underline" dir="auto">
                    {item.name}
                  </span>
                  <span className="text-xs text-muted-foreground" dir="ltr">
                    /offers/{item.slug}
                  </span>
                </button>
              </TableCell>
              <TableCell className="whitespace-nowrap tabular-nums">{valueLabel(locale, copy, item)}</TableCell>
              <TableCell className="hidden sm:table-cell">{copy.campaigns.targets[item.target]}</TableCell>
              <TableCell>
                <StatusBadge tone={STATUS_TONE[item.status]}>{copy.statuses[item.status]}</StatusBadge>
              </TableCell>
              <TableCell className="hidden text-muted-foreground lg:table-cell">{periodLabel(locale, copy, item.startsAt, item.endsAt)}</TableCell>
              <TableCell className="hidden text-end tabular-nums md:table-cell">{formatNumber(locale, item.units)}</TableCell>
              <TableCell className="hidden text-end whitespace-nowrap tabular-nums md:table-cell">{formatMoney(locale, item.sales)}</TableCell>
              <TableCell className="text-end">
                <Link href={localizePath(locale, `/offers/${item.slug}`)} target="_blank" rel="noopener" aria-label={copy.campaigns.viewPage} title={copy.campaigns.viewPage} className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
                  <ExternalLinkIcon aria-hidden className="size-4" />
                </Link>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
};
