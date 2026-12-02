'use client';

import type { AdminProductsPage, ProductStatus, StockFilter } from '@nuvora/contracts';
import { useQueries, useQuery } from '@tanstack/react-query';
import { AlertTriangleIcon, ChartNoAxesCombinedIcon, ImageIcon, PackageCheckIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { hasPermission, useCurrentUser } from '@/features/auth/use-session';
import { listProducts } from '@/features/products/api';
import { PRODUCTS_QUERY_KEY, productHref } from '@/features/products/components/products-screen';
import type { ProductsQuery } from '@/features/products/query';
import { localizePath } from '@/i18n/config';
import { formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';

/** Only `total` is read from these, so one row per request is enough. */
const COUNT_QUERY: ProductsQuery = { sort: 'updated', order: 'desc', page: 1, pageSize: 1 };
const ALERTS_SHOWN = 6;
const CHART_HEIGHT = 220;
const DONUT_INNER = 58;
const DONUT_OUTER = 88;
const BAR_RADIUS = 6;
const BAR_MARGIN = { top: 4, right: 12, bottom: 4, left: 12 } as const;
const AXIS_TICK_SIZE = 13;
const ALERT_SKELETONS = 3;

const STOCK_LEVELS = ['in', 'low', 'out'] as const satisfies readonly StockFilter[];
const STATUSES = ['active', 'draft', 'archived'] as const satisfies readonly ProductStatus[];

/**
 * Chart colours from the design system tokens. Each pair also differs in
 * lightness, so the slices stay distinguishable without colour vision.
 */
const STOCK_COLORS: Readonly<Record<StockFilter, string>> = { in: 'var(--success)', low: 'var(--dawn)', out: 'var(--deal)' };
const STATUS_COLORS: Readonly<Record<ProductStatus, string>> = { active: 'var(--nv-primary)', draft: 'var(--line-strong)', archived: 'var(--line)' };

const countKey = (filter: Partial<ProductsQuery>): readonly unknown[] => [PRODUCTS_QUERY_KEY, 'overview-count', filter];

const totalOf = (page: AdminProductsPage | undefined): number | null => (page === undefined ? null : page.total);

type Slice = { key: string; label: string; value: number; color: string };

const ChartTooltip = ({ active, payload }: { active?: boolean; payload?: ReadonlyArray<{ payload: Slice }> }): ReactNode => {
  const { locale } = useI18n();
  const slice = active ? payload?.[0]?.payload : undefined;
  if (!slice) return null;
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
      <span className="font-semibold">{slice.label}</span> <span className="tabular-nums">{formatNumber(locale, slice.value)}</span>
    </div>
  );
};

const Legend = ({ slices }: { slices: readonly Slice[] }): ReactNode => {
  const { locale } = useI18n();
  return (
    <ul className="flex flex-col gap-2 text-sm">
      {slices.map((slice) => (
        <li key={slice.key} className="flex items-center gap-2">
          <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: slice.color }} />
          <span className="flex-1 text-muted-foreground">{slice.label}</span>
          <span className="font-semibold tabular-nums">{formatNumber(locale, slice.value)}</span>
        </li>
      ))}
    </ul>
  );
};

const ChartState = ({ isLoading, isError, isEmpty, children }: { isLoading: boolean; isError: boolean; isEmpty: boolean; children: ReactNode }): ReactNode => {
  const { t } = useI18n();
  if (isLoading) return <Skeleton className="w-full rounded-lg" style={{ height: CHART_HEIGHT }} />;
  if (isError) return <p className="py-10 text-center text-sm text-muted-foreground">{t.admin.overview.insightsError}</p>;
  if (isEmpty) return <p className="py-10 text-center text-sm text-muted-foreground">{t.admin.overview.insightsEmpty}</p>;
  return children;
};

/** Stock health of active products, as a donut with a legend that carries the numbers. */
const StockHealthCard = (): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.overview;
  const results = useQueries({
    queries: STOCK_LEVELS.map((stock) => ({
      queryKey: countKey({ status: 'active', stock }),
      queryFn: () => listProducts({ ...COUNT_QUERY, status: 'active', stock }),
    })),
  });
  const slices: Slice[] = STOCK_LEVELS.map((stock, index) => ({
    key: stock,
    label: copy.stockLevels[stock],
    value: totalOf(results[index]?.data) ?? 0,
    color: STOCK_COLORS[stock],
  }));
  const isLoading = results.some((result) => result.isPending);
  const isError = results.some((result) => result.isError);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.stockTitle}</CardTitle>
        <CardDescription>{copy.stockHint}</CardDescription>
        <CardAction>
          <PackageCheckIcon aria-hidden className="size-4 text-muted-foreground" />
        </CardAction>
      </CardHeader>
      <CardContent>
        <ChartState isLoading={isLoading} isError={isError} isEmpty={slices.every((slice) => slice.value === 0)}>
          <div className="grid items-center gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div style={{ height: CHART_HEIGHT }} role="img" aria-label={slices.map((slice) => `${slice.label}: ${slice.value}`).join(', ')}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={slices} dataKey="value" nameKey="label" innerRadius={DONUT_INNER} outerRadius={DONUT_OUTER} paddingAngle={2} stroke="var(--card)">
                    {slices.map((slice) => (
                      <Cell key={slice.key} fill={slice.color} />
                    ))}
                  </Pie>
                  <Tooltip content={<ChartTooltip />} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <Legend slices={slices} />
          </div>
        </ChartState>
      </CardContent>
    </Card>
  );
};

/** How the catalogue splits by publishing status. */
const CatalogueStatusCard = (): ReactNode => {
  const { t, direction } = useI18n();
  const copy = t.admin.overview;
  const results = useQueries({
    queries: STATUSES.map((status) => ({
      queryKey: countKey({ status }),
      queryFn: () => listProducts({ ...COUNT_QUERY, status }),
    })),
  });
  const bars: Slice[] = STATUSES.map((status, index) => ({
    key: status,
    label: copy.statuses[status],
    value: totalOf(results[index]?.data) ?? 0,
    color: STATUS_COLORS[status],
  }));
  const isLoading = results.some((result) => result.isPending);
  const isError = results.some((result) => result.isError);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.catalogueTitle}</CardTitle>
        <CardDescription>{copy.catalogueHint}</CardDescription>
      </CardHeader>
      <CardContent>
        <ChartState isLoading={isLoading} isError={isError} isEmpty={bars.every((bar) => bar.value === 0)}>
          <div style={{ height: CHART_HEIGHT }} role="img" aria-label={bars.map((bar) => `${bar.label}: ${bar.value}`).join(', ')}>
            <ResponsiveContainer width="100%" height="100%">
              {/* Recharts draws in SVG coordinates: mirror the category axis for RTL. */}
              <BarChart data={bars} layout="vertical" margin={BAR_MARGIN}>
                <XAxis type="number" allowDecimals={false} hide reversed={direction === 'rtl'} />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={96}
                  orientation={direction === 'rtl' ? 'right' : 'left'}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: 'var(--ink-muted)', fontSize: AXIS_TICK_SIZE }}
                />
                <Tooltip cursor={{ fill: 'var(--muted)' }} content={<ChartTooltip />} />
                <Bar dataKey="value" radius={BAR_RADIUS} barSize={22}>
                  {bars.map((bar) => (
                    <Cell key={bar.key} fill={bar.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartState>
      </CardContent>
    </Card>
  );
};

const AlertsBody = ({ isLoading, isError, isEmpty, children }: { isLoading: boolean; isError: boolean; isEmpty: boolean; children: ReactNode }): ReactNode => {
  const { t } = useI18n();
  if (isLoading) {
    return (
      <div className="flex flex-col gap-3">
        {Array.from({ length: ALERT_SKELETONS }, (_, index) => (
          <Skeleton key={index} className="h-12 w-full" />
        ))}
      </div>
    );
  }
  if (isError) return <p className="py-6 text-center text-sm text-muted-foreground">{t.admin.overview.insightsError}</p>;
  if (isEmpty) {
    return (
      <p className="flex items-center justify-center gap-2 py-6 text-sm text-success">
        <PackageCheckIcon aria-hidden className="size-4" />
        {t.admin.overview.alertsNone}
      </p>
    );
  }
  return children;
};

/** Active products that are out of stock first, then low: the restock list. */
const InventoryAlertsCard = (): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.overview;
  const [out, low] = useQueries({
    queries: (['out', 'low'] as const).map((stock) => ({
      queryKey: [PRODUCTS_QUERY_KEY, 'overview-alerts', stock],
      queryFn: () => listProducts({ sort: 'stock', order: 'asc', page: 1, pageSize: ALERTS_SHOWN, status: 'active', stock }),
    })),
  });
  const items = [...(out?.data?.items ?? []).map((item) => ({ item, stock: 'out' as const })), ...(low?.data?.items ?? []).map((item) => ({ item, stock: 'low' as const }))].slice(0, ALERTS_SHOWN);
  const isLoading = Boolean(out?.isPending || low?.isPending);
  const isError = Boolean(out?.isError || low?.isError);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.alertsTitle}</CardTitle>
        <CardDescription>{copy.alertsHint}</CardDescription>
        <CardAction>
          <Link href={localizePath(locale, '/admin/products')} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            {copy.alertsAction}
          </Link>
        </CardAction>
      </CardHeader>
      <CardContent>
        <AlertsBody isLoading={isLoading} isError={isError} isEmpty={items.length === 0}>
          <ul className="divide-y">
            {items.map(({ item, stock }) => (
              <li key={item.id}>
                <Link href={productHref(locale, item.id)} className="flex items-center gap-3 py-2.5 hover:bg-muted/60">
                  <span className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted">
                    {item.thumbnailUrl ? (
                      // Back-office thumbnails are small Cloudinary renditions; a plain img avoids remote-pattern config here.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.thumbnailUrl} alt="" className="size-full object-cover" />
                    ) : (
                      <ImageIcon aria-hidden className="size-4 text-muted-foreground" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium" dir="auto">
                    {item.title}
                  </span>
                  <span className="text-xs font-semibold tabular-nums text-muted-foreground">{formatNumber(locale, item.available)}</span>
                  <span
                    className={
                      stock === 'out'
                        ? 'rounded-sm bg-deal px-2 py-0.5 text-xs font-bold text-white'
                        : 'rounded-sm bg-dawn px-2 py-0.5 text-xs font-bold text-on-dawn'
                    }
                  >
                    {copy.stockLevels[stock]}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </AlertsBody>
      </CardContent>
    </Card>
  );
};

/**
 * Sales, revenue, orders, average order value and best sellers need the orders
 * API, which does not exist yet. This card says so instead of drawing invented figures.
 */
const SalesAwaitingCard = (): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.overview;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.salesTitle}</CardTitle>
        <CardDescription>{copy.salesHint}</CardDescription>
        <CardAction>
          <ChartNoAxesCombinedIcon aria-hidden className="size-4 text-muted-foreground" />
        </CardAction>
      </CardHeader>
      <CardContent>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {copy.salesMetrics.map((metric) => (
            <li key={metric} className="rounded-lg border border-dashed p-3">
              <p className="text-xs text-muted-foreground">{metric}</p>
              <p className="mt-1 font-heading text-xl font-semibold text-muted-foreground">—</p>
            </li>
          ))}
        </ul>
        <p className="mt-4 flex items-start gap-2 text-sm text-muted-foreground">
          <AlertTriangleIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-dawn-ink" />
          {copy.salesPending}
        </p>
      </CardContent>
    </Card>
  );
};

/** Catalogue and inventory insights, from the admin products API. Hidden without products.read. */
export const CatalogInsights = (): ReactNode => {
  const user = useCurrentUser();
  const { t } = useI18n();
  // Warm the shared cache key so the products screen opens instantly afterwards.
  useQuery({ queryKey: countKey({}), queryFn: () => listProducts(COUNT_QUERY), enabled: hasPermission(user, 'products.read') });

  return (
    <section aria-label={t.admin.overview.insightsTitle} className="mt-6 flex flex-col gap-4">
      <SalesAwaitingCard />
      {hasPermission(user, 'products.read') ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <StockHealthCard />
          <CatalogueStatusCard />
          <InventoryAlertsCard />
        </div>
      ) : null}
    </section>
  );
};
