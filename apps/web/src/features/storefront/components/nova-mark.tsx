'use client';

import { motion, useReducedMotion } from 'motion/react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Hero artwork: the Nuvora symbol, large, on a brand-aurora field (a marketing
 * ground the design system allows). The page's one orchestrated motion: the
 * monoline N draws itself, then the nova spark lights up. Decorative only.
 * Geometry and colours are the logo's own (components/brand/logo.tsx).
 */

const N_PATH = 'M16 48V16L44 48V30';
const SPARK_PATH = 'M44 5Q44 13 52 13Q44 13 44 21Q44 13 36 13Q44 13 44 5Z';
const SYMBOL_STROKE = 9;
const DRAW_SECONDS = 0.9;
const SPARK_DELAY_SECONDS = 0.75;
const SPARK_SECONDS = 0.45;
const SPARK_START_SCALE = 0.2;
const SPARK_START_ROTATION = -90;
/** Cubic-bezier control points of a soft "out" curve. */
const EASE_X1 = 0.22;
const EASE_X2 = 0.36;
const EASE_OUT = [EASE_X1, 1, EASE_X2, 1] as const;

export const NovaMark = ({ className }: { className?: string }): ReactNode => {
  const reduceMotion = useReducedMotion();

  return (
    <div
      aria-hidden
      className={cn('flex aspect-square items-center justify-center rounded-3xl bg-brand-aurora', className)}
    >
      <svg viewBox="0 0 64 64" className="size-3/5 overflow-visible" focusable="false">
        <motion.path
          d={N_PATH}
          fill="none"
          stroke="var(--brand-bone)"
          strokeWidth={SYMBOL_STROKE}
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={reduceMotion ? false : { pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: DRAW_SECONDS, ease: EASE_OUT }}
        />
        <motion.path
          d={SPARK_PATH}
          fill="var(--brand-dawn)"
          style={{ transformOrigin: '44px 13px', transformBox: 'view-box' }}
          initial={reduceMotion ? false : { opacity: 0, scale: SPARK_START_SCALE, rotate: SPARK_START_ROTATION }}
          animate={{ opacity: 1, scale: 1, rotate: 0 }}
          transition={{ delay: SPARK_DELAY_SECONDS, duration: SPARK_SECONDS, ease: EASE_OUT }}
        />
      </svg>
    </div>
  );
};
