'use client';

import { motion, useReducedMotion } from 'motion/react';
import type { ReactNode } from 'react';

const EASE_X1 = 0.22;
const EASE_X2 = 0.36;
const EASE_OUT = [EASE_X1, 1, EASE_X2, 1] as const;
const REVEAL_SECONDS = 1;
/** The picture settles from a slight zoom while the mask opens. */
const START_SCALE = 1.08;
const VIEWPORT = { once: true, margin: '0px 0px -10% 0px' } as const;

/**
 * A picture uncovered by a mask that lifts from the bottom edge, the same in
 * both reading directions. Clip-path and transform only; shown as is under
 * reduced motion.
 */
export const MaskReveal = ({ children, className }: { children: ReactNode; className?: string }): ReactNode => {
  const reduceMotion = useReducedMotion();
  if (reduceMotion) return <div className={className}>{children}</div>;

  return (
    <motion.div
      className={className}
      initial={{ clipPath: 'inset(100% 0% 0% 0%)' }}
      whileInView={{ clipPath: 'inset(0% 0% 0% 0%)' }}
      viewport={VIEWPORT}
      transition={{ duration: REVEAL_SECONDS, ease: EASE_OUT }}
    >
      <motion.div
        className="absolute inset-0"
        initial={{ scale: START_SCALE }}
        whileInView={{ scale: 1 }}
        viewport={VIEWPORT}
        transition={{ duration: REVEAL_SECONDS, ease: EASE_OUT }}
      >
        {children}
      </motion.div>
    </motion.div>
  );
};
