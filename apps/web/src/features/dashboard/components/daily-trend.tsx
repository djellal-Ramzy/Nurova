'use client';

import type { DashboardOverview } from '@nuvora/contracts';
import { useReducedMotion } from 'motion/react';
import type { ReactNode } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipProps } from 'recharts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatMoney, formatStoreDay } from '@/features/analytics/format';
import { fill, formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { trendPoints, type TrendPoint } from '../model';

const CHART_HEIGHT = 240;
/** The line draws once, after the band's bars (spec §8.2). */
const DRAW_DELAY_MS = 600;
const DRAW_MS = 1000;
const AXIS_TICK_SIZE = 12;
const Y_AXIS_WIDTH = 72;
const CHART_GUTTER = 8;
const CHART_MARGIN = { top: CHART_GUTTER, right: CHART_GUTTER, bottom: 0, left: CHART_GUTTER } as const;
const FILL_OPACITY_TOP = 0.28;
const DAY_OF_MONTH = 'YYYY-MM-'.length;
const GRADIENT_ID = 'delivered-money-fill';

const TrendTooltip = ({ active, payload }: TooltipProps<number, string>): ReactNode => {
  const { locale, t } = useI18n();
  const point = payload?.[0]?.payload as TrendPoint | undefined;
  if (!active || !point) return null;
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-sm">
      <p className="mb-1 text-muted-foreground">{formatStoreDay(locale, point.date)}</p>
      <p className="font-semibold tabular-nums">{formatMoney(locale, String(point.money))}</p>
      <p className="text-muted-foreground tabular-nums">{fill(t.admin.dashboard.trend.orders, { count: formatNumber(locale, point.orders) })}</p>
    </div>
  );
};

/** Delivered money per Algiers day: one Dawn series, with a text summary for screen readers. */
export const DailyTrend = ({ daily }: { daily: DashboardOverview['daily'] }): ReactNode => {
  const { locale, direction, t } = useI18n();
  const copy = t.admin.dashboard.trend;
  const reduced = useReducedMotion();
  const points = trendPoints(daily, direction);
  const total = points.reduce((sum, point) => sum + point.money, 0);
  const best = points.reduce((top, point) => Math.max(top, point.money), 0);
  const summary = fill(copy.summary, { days: formatNumber(locale, points.length), total: formatMoney(locale, String(total)), best: formatMoney(locale, String(best)) });

  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
        {total > 0 ? <CardDescription>{summary}</CardDescription> : null}
      </CardHeader>
      <CardContent>
        {total === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">{copy.empty}</p>
        ) : (
          <div aria-hidden style={{ height: CHART_HEIGHT }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={points} margin={CHART_MARGIN}>
                <defs>
                  <linearGradient id={GRADIENT_ID} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--dawn)" stopOpacity={FILL_OPACITY_TOP} />
                    <stop offset="100%" stopColor="var(--dawn)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--line)" />
                <XAxis dataKey="date" tickFormatter={(date: string) => formatNumber(locale, Number(date.slice(DAY_OF_MONTH)))} tick={{ fontSize: AXIS_TICK_SIZE, fill: 'var(--muted-foreground)' }} tickLine={false} axisLine={false} minTickGap={16} />
                <YAxis
                  orientation={direction === 'rtl' ? 'right' : 'left'}
                  width={Y_AXIS_WIDTH}
                  tickFormatter={(value: number) => formatNumber(locale, value)}
                  tick={{ fontSize: AXIS_TICK_SIZE, fill: 'var(--muted-foreground)' }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip content={<TrendTooltip />} cursor={{ stroke: 'var(--line-strong)' }} />
                <Area
                  type="monotone"
                  dataKey="money"
                  stroke="var(--dawn)"
                  strokeWidth={2}
                  fill={`url(#${GRADIENT_ID})`}
                  isAnimationActive={!reduced}
                  animationBegin={DRAW_DELAY_MS}
                  animationDuration={DRAW_MS}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
};
