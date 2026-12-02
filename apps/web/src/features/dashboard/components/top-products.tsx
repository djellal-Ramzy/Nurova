'use client';

import type { DashboardOverview } from '@nuvora/contracts';
import type { ReactNode } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatMoney, formatRate } from '@/features/analytics/format';
import { formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';

/** Best sellers of the period by delivered units, with the money they brought and how often they came back. */
export const TopProducts = ({ products }: { products: DashboardOverview['topProducts'] }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.dashboard.products;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
      </CardHeader>
      <CardContent>
        {products.length === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">{copy.empty}</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="pb-2 text-start font-normal">
                  <span className="sr-only">{t.admin.reports.columns.product}</span>
                </th>
                <th scope="col" className="pb-2 text-end font-normal">{copy.delivered}</th>
                <th scope="col" className="pb-2 text-end font-normal">{copy.money}</th>
                <th scope="col" className="pb-2 text-end font-normal">{copy.returnRate}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {products.map((product) => (
                <tr key={product.variantId ?? product.sku}>
                  <td className="max-w-0 py-2 pe-3">
                    <p className="truncate font-medium">{product.title}</p>
                    <p className="truncate text-xs text-muted-foreground">{product.sku}</p>
                  </td>
                  <td className="py-2 text-end tabular-nums">{formatNumber(locale, product.deliveredUnits)}</td>
                  <td className="py-2 ps-3 text-end tabular-nums whitespace-nowrap">{formatMoney(locale, product.deliveredMoney)}</td>
                  <td className="py-2 ps-3 text-end tabular-nums text-muted-foreground">{formatRate(locale, product.returnRate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
};
