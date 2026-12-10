'use client';

import { motion, useReducedMotion, useScroll, useTransform } from 'motion/react';
import { useRef, type ReactNode } from 'react';

/** Default drift, in percent of the layer's own height, each way. */
const DEFAULT_SHIFT = 6;

type ParallaxProps = {
  children: ReactNode;
  className?: string;
  /** How far the layer drifts each way, in percent of its height. */
  shift?: number;
};

/**
 * A layer that drifts against the scroll while its frame crosses the screen,
 * so it reads as sitting deeper than the page. Give the layer some bleed
 * (a slight scale) so the drift never shows an edge. Still under reduced motion.
 */
export const Parallax = ({ children, className, shift = DEFAULT_SHIFT }: ParallaxProps): ReactNode => {
  const ref = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end start'] });
  const y = useTransform(scrollYProgress, [0, 1], [`-${shift}%`, `${shift}%`]);

  return (
    <div ref={ref} className={className}>
      <motion.div className="absolute inset-0 will-change-transform" style={reduceMotion ? undefined : { y }}>
        {children}
      </motion.div>
    </div>
  );
};
