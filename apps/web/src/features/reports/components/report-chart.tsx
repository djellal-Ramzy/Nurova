'use client';

import { useReducedMotion } from 'motion/react';
import type { ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatMoney, formatRate } from '@/features/analytics/format';
import { formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import type { ChartFormat, ChartRow } from '../model';

const CHART_HEIGHT = 200;
const BAR_RADIUS = 4;
const AXIS_TICK_SIZE = 12;
const LABEL_WIDTH = 120;
const VALUE_AXIS_WIDTH = 64;
const DAY_OF_MONTH = 'YYYY-MM-'.length;
const ANIMATION_MS = 400;

type ReportChartProps = {
  rows: readonly ChartRow[];
  format: ChartFormat;
  /** Days run along the bottom; everything else is ranked bars with names. */
  overTime: boolean;
  /** Name of a row without a label (a removed staff member). */
  missingLabel: string;
  summary: string;
};

/** One small chart above a report table; a text summary stands in for it for screen readers. */
export const ReportChart = ({ rows, format, overTime, missingLabel, summary }: ReportChartProps): ReactNode => {
  const { locale, direction } = useI18n();
  const reduced = useReducedMotion();
  const valueOf = (value: number): string => (format === 'money' ? formatMoney(locale, String(value)) : formatRate(locale, value));
  const rtl = direction === 'rtl';
  const data = rows.map((row) => ({ label: row.label ?? missingLabel, value: row.value }));
  const ordered = overTime && rtl ? data.toReversed() : data;

  return (
    <figure className="rounded-xl border bg-card p-4">
      <div aria-hidden style={{ height: CHART_HEIGHT }}>
        <ResponsiveContainer width="100%" height="100%">
          {overTime ? (
            <BarChart data={ordered}>
              <CartesianGrid vertical={false} stroke="var(--line)" />
              <XAxis dataKey="label" tickFormatter={(day: string) => formatNumber(locale, Number(day.slice(DAY_OF_MONTH)))} tick={{ fontSize: AXIS_TICK_SIZE, fill: 'var(--muted-foreground)' }} tickLine={false} axisLine={false} />
              <YAxis orientation={rtl ? 'right' : 'left'} width={VALUE_AXIS_WIDTH} tickFormatter={(value: number) => formatNumber(locale, value)} tick={{ fontSize: AXIS_TICK_SIZE, fill: 'var(--muted-foreground)' }} tickLine={false} axisLine={false} />
              <Tooltip formatter={(value: number) => valueOf(value)} cursor={{ fill: 'var(--muted)' }} />
              <Bar dataKey="value" fill="var(--dawn)" radius={[BAR_RADIUS, BAR_RADIUS, 0, 0]} isAnimationActive={!reduced} animationDuration={ANIMATION_MS} />
            </BarChart>
          ) : (
            <BarChart data={ordered} layout="vertical">
              <XAxis type="number" hide reversed={rtl} />
              <YAxis type="category" dataKey="label" orientation={rtl ? 'right' : 'left'} width={LABEL_WIDTH} tick={{ fontSize: AXIS_TICK_SIZE, fill: 'var(--muted-foreground)' }} tickLine={false} axisLine={false} />
              <Tooltip formatter={(value: number) => valueOf(value)} cursor={{ fill: 'var(--muted)' }} />
              <Bar dataKey="value" fill="var(--nv-primary)" radius={BAR_RADIUS} isAnimationActive={!reduced} animationDuration={ANIMATION_MS} />
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
      <figcaption className="sr-only">{summary}</figcaption>
    </figure>
  );
};
