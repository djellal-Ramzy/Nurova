'use client';

import type { DashboardOverview } from '@nuvora/contracts';
import { TrendingDownIcon, TrendingUpIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { CountUp } from '@/features/analytics/count-up';
import { changePercent, changePoints, formatMoney, formatRate, formatSignedPercent, formatSignedPoints, formatStoreDay } from '@/features/analytics/format';
import { PeriodPicker } from '@/features/analytics/period-picker';
import type { PeriodSelection } from '@/features/analytics/period';
import { fill, formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { cn } from '@/lib/utils';
import { pipelineStages } from '../model';
import { Pipeline } from './pipeline';

const STAGE_COUNT = 4;
const PANEL = 'rounded-xl border border-transparent bg-brand-spruce p-5 text-white sm:p-8 dark:border-white/10';
const FIGURE = 'font-[family-name:var(--font-display)] font-semibold tabular-nums';

type PickerProps = { selection: PeriodSelection; onSelect: (selection: PeriodSelection) => void; today: string };

type CashBandProps = PickerProps & { overview: DashboardOverview };

/** Up, down or flat against the previous period; the sign is in the text too, not only in the icon. */
const ChangeChip = ({ value, label }: { value: number | null; label: string }): ReactNode => {
  const Icon = value !== null && value < 0 ? TrendingDownIcon : TrendingUpIcon;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md bg-white/10 px-2 py-1 text-xs font-medium text-white/85 tabular-nums">
      {value === null || value === 0 ? null : <Icon aria-hidden className="size-3.5 rtl:-scale-x-100" />}
      {label}
    </span>
  );
};

/** The dashboard's one bold element: delivered money, profit and the COD pipeline on Spruce (spec §8.1). */
export const CashBand = ({ overview, selection, onSelect, today }: CashBandProps): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.dashboard;
  const { cash, profit, pipeline, rates, period, previousPeriod } = overview;
  const money = Number(cash.deliveredMoney.current);
  const moneyChange = changePercent(money, Number(cash.deliveredMoney.previous));
  const range = { from: formatStoreDay(locale, period.from), to: formatStoreDay(locale, period.to) };
  const profitChange = profit ? changePercent(Number(profit.estimated.current), Number(profit.estimated.previous)) : null;
  const pointsOf = (rate: { current: number | null; previous: number | null }): string | null => {
    const points = changePoints(rate.current, rate.previous);
    return points === null ? null : formatSignedPoints(locale, points, copy.band.points);
  };

  return (
    <section aria-labelledby="cash-band-title" className={PANEL}>
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 flex-col gap-3">
          <h2 id="cash-band-title" className="text-sm font-medium text-white/75">
            {copy.band.deliveredMoney}
          </h2>
          <CountUp value={money} format={(value) => formatMoney(locale, String(value))} className={cn(FIGURE, 'text-4xl leading-none text-dawn sm:text-6xl')} />
          <p className="text-xs text-white/60">{fill(copy.band.help, range)}</p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-white/80">
            <ChangeChip
              value={moneyChange}
              label={moneyChange === null ? copy.band.noPrevious : fill(copy.band.vsPrevious, { change: formatSignedPercent(locale, moneyChange), days: formatNumber(locale, previousPeriod.days) })}
            />
            <span className="tabular-nums">
              {fill(copy.band.deliveredOrders, { count: formatNumber(locale, cash.deliveredOrders.current), average: formatMoney(locale, cash.averageDeliveredOrder.current) })}
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-5 lg:items-end">
          <PeriodPicker value={selection} onChange={onSelect} today={today} tone="dark" />
          {profit ? (
            <div className="flex flex-col gap-1 lg:items-end">
              <span className="text-xs text-white/70">{copy.band.profit}</span>
              <span className={cn(FIGURE, 'text-2xl text-white')}>{formatMoney(locale, profit.estimated.current)}</span>
              {profitChange === null ? null : <ChangeChip value={profitChange} label={formatSignedPercent(locale, profitChange)} />}
              {profit.unitsWithoutCost > 0 ? (
                <p className="max-w-64 text-xs text-white/60 lg:text-end">{fill(copy.band.profitIncomplete, { count: formatNumber(locale, profit.unitsWithoutCost) })}</p>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      <div className="mt-8 border-t border-white/10 pt-6">
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h3 className="text-base font-semibold">{copy.pipeline.title}</h3>
            <p className="text-xs text-white/60">{fill(copy.pipeline.help, range)}</p>
          </div>
          <dl className="flex gap-6 text-xs">
            {(['confirmation', 'delivery'] as const).map((key) => (
              <div key={key} className="flex flex-col gap-0.5">
                <dt className="text-white/60">{key === 'confirmation' ? copy.pipeline.confirmationRate : copy.pipeline.deliveryRate}</dt>
                <dd className="flex items-baseline gap-2">
                  <span className={cn(FIGURE, 'text-lg text-white')}>{formatRate(locale, rates[key].current)}</span>
                  {pointsOf(rates[key]) === null ? null : <span className="text-white/60 tabular-nums">{pointsOf(rates[key])}</span>}
                </dd>
              </div>
            ))}
          </dl>
        </div>
        {pipeline.current.placed === 0 ? (
          <p className="py-6 text-sm text-white/70">{copy.pipeline.empty}</p>
        ) : (
          <Pipeline stages={pipelineStages(pipeline.current)} replayKey={`${period.from}/${period.to}`} />
        )}
      </div>
    </section>
  );
};

/** Same shape as the band, so nothing shifts when the numbers arrive. */
export const CashBandSkeleton = ({ picker }: { picker?: ReactNode }): ReactNode => (
  <section aria-busy className={PANEL}>
    <div className="flex flex-col gap-6 lg:flex-row lg:justify-between">
      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-28 bg-white/10" />
        <Skeleton className="h-10 w-64 bg-white/10 sm:h-15" />
        <Skeleton className="h-3 w-48 bg-white/10" />
        <Skeleton className="h-6 w-56 bg-white/10" />
      </div>
      {picker ?? <Skeleton className="h-8 w-72 bg-white/10" />}
    </div>
    <div className="mt-8 grid grid-cols-2 gap-4 border-t border-white/10 pt-6 lg:grid-cols-4">
      {Array.from({ length: STAGE_COUNT }, (_, index) => (
        <div key={index} className="flex flex-col gap-2">
          <Skeleton className="h-4 w-20 bg-white/10" />
          <Skeleton className="h-8 w-16 bg-white/10" />
          <Skeleton className="h-2 w-full bg-white/10" />
        </div>
      ))}
    </div>
  </section>
);

/** The band failed to load: what happened and a way to try again, period picker still usable. */
export const CashBandError = ({ onRetry, selection, onSelect, today }: PickerProps & { onRetry: () => void }): ReactNode => {
  const { t } = useI18n();
  return (
    <section role="alert" className={cn(PANEL, 'flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between')}>
      <div className="flex flex-col items-start gap-3">
        <p className="text-sm text-white/85">{t.admin.dashboard.error}</p>
        <button type="button" onClick={onRetry} className={buttonVariants({ size: 'sm', className: 'bg-white text-brand-spruce hover:bg-white/90' })}>
          {t.admin.dashboard.retry}
        </button>
      </div>
      <PeriodPicker value={selection} onChange={onSelect} today={today} tone="dark" />
    </section>
  );
};
