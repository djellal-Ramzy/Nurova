'use client';

import { motion, useReducedMotion, type Variants } from 'motion/react';
import type { CSSProperties, ReactNode } from 'react';

const EASE_X1 = 0.22;
const EASE_X2 = 0.36;
const EASE_OUT = [EASE_X1, 1, EASE_X2, 1] as const;
const DRAW_SECONDS = 1.2;
const VIEWPORT = { once: true, margin: '0px 0px -15% 0px' } as const;

type DrawLineProps = { className?: string; style?: CSSProperties; delay?: number };

/**
 * A horizontal connector drawn from the reading start, once it scrolls into
 * view: left to right, mirrored in RTL. Decorative; full length under reduced motion.
 */
export const DrawLine = ({ className, style, delay = 0 }: DrawLineProps): ReactNode => {
  const reduceMotion = useReducedMotion();
  // The box watches the viewport: a flat path has no area to intersect with.
  const trigger = reduceMotion ? { initial: false as const } : { initial: 'hidden', whileInView: 'shown', viewport: VIEWPORT };
  const stroke: Variants = {
    hidden: { pathLength: 0 },
    shown: { pathLength: 1, transition: { duration: DRAW_SECONDS, ease: EASE_OUT, delay } },
  };

  return (
    <motion.div aria-hidden className={className} style={style} {...trigger}>
      {/* The box sets the size: an absolutely placed svg would keep its intrinsic width. */}
      <svg viewBox="0 0 100 2" preserveAspectRatio="none" className="block size-full overflow-visible rtl:-scale-x-100">
        <motion.path d="M0 1 H100" stroke="currentColor" strokeWidth={2} vectorEffect="non-scaling-stroke" fill="none" variants={reduceMotion ? undefined : stroke} />
      </svg>
    </motion.div>
  );
};
