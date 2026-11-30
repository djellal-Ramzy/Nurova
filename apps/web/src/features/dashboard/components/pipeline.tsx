'use client';

import { motion, useReducedMotion } from 'motion/react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { formatRate } from '@/features/analytics/format';
import { fill, formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { EASE_OUT_CUBIC } from '@/features/analytics/motion';
import type { PipelineStage } from '../model';

/** Each bar grows in reading direction, one stage after another (spec §8.2). */
const BAR_DURATION_S = 0.7;
const BAR_STAGGER_S = 0.1;
const PERCENT = 100;

type PipelineProps = {
  stages: readonly PipelineStage[];
  /** Changes when the period changes, so the bars grow again. */
  replayKey: string;
};

/** Placed → confirmed → shipped → delivered, with leaks in red and pending counts muted. */
export const Pipeline = ({ stages, replayKey }: PipelineProps): ReactNode => {
  const { locale, direction, t } = useI18n();
  const copy = t.admin.dashboard.pipeline;
  const reduced = useReducedMotion();

  return (
    <ol className="grid grid-cols-2 gap-x-4 gap-y-6 lg:grid-cols-4">
      {stages.map((stage, index) => {
        const delivered = stage.key === 'delivered';
        return (
          <li key={stage.key} className="flex min-w-0 flex-col gap-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm text-white/75">{copy[stage.key]}</span>
              {stage.conversion === null ? null : (
                <span className="text-xs text-white/60 tabular-nums">{fill(copy.conversion, { rate: formatRate(locale, stage.conversion) })}</span>
              )}
            </div>
            <span className={cn('font-[family-name:var(--font-display)] text-3xl font-semibold tabular-nums', delivered ? 'text-dawn' : 'text-white')}>
              {formatNumber(locale, stage.count)}
            </span>
            <div className="h-2 overflow-hidden rounded-full bg-white/10" aria-hidden>
              <motion.div
                key={replayKey}
                className={cn('h-full rounded-full', delivered ? 'bg-dawn' : 'bg-white/70')}
                style={{ width: `${stage.share * PERCENT}%`, transformOrigin: direction === 'rtl' ? 'right' : 'left' }}
                initial={reduced ? false : { scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: BAR_DURATION_S, delay: index * BAR_STAGGER_S, ease: EASE_OUT_CUBIC }}
              />
            </div>
            <div className="flex min-h-5 flex-wrap gap-x-3 gap-y-1 text-xs">
              {stage.leak && stage.leak.count > 0 ? (
                <span className="rounded-sm bg-red-500/20 px-1.5 py-0.5 font-medium text-red-200">{fill(copy[stage.leak.key], { count: formatNumber(locale, stage.leak.count) })}</span>
              ) : null}
              {stage.pending && stage.pending.count > 0 ? (
                <span className="py-0.5 text-white/60">{fill(copy[stage.pending.key], { count: formatNumber(locale, stage.pending.count) })}</span>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
};
