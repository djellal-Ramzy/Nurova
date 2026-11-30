'use client';

import { animate, useReducedMotion } from 'motion/react';
import { EASE_OUT_CUBIC } from './motion';
import { useEffect, useRef, useState, type ReactNode } from 'react';

/** First appearance: from zero (spec §8.2). */
const FIRST_DURATION_S = 0.9;
/** A new period: from the old value to the new one. */
const CHANGE_DURATION_S = 0.4;

type CountUpProps = { value: number; format: (value: number) => string; className?: string };

/**
 * A number that counts to its value once, then tweens when it changes.
 * Screen readers get the final value at once; with reduced motion the
 * final value is shown without animation.
 */
export const CountUp = ({ value, format, className }: CountUpProps): ReactNode => {
  const reduced = useReducedMotion();
  const shown = useRef<number | null>(null);
  const [animated, setDisplay] = useState(0);
  const display = reduced ? value : animated;

  useEffect(() => {
    if (reduced) {
      shown.current = value;
      return undefined;
    }
    const from = shown.current ?? 0;
    const controls = animate(from, value, {
      duration: shown.current === null ? FIRST_DURATION_S : CHANGE_DURATION_S,
      ease: EASE_OUT_CUBIC,
      onUpdate: (latest) => setDisplay(latest),
      onComplete: () => {
        shown.current = value;
      },
    });
    return () => {
      shown.current = value;
      controls.stop();
    };
  }, [value, reduced]);

  return (
    <span className={className}>
      <span aria-hidden>{format(display)}</span>
      <span className="sr-only">{format(value)}</span>
    </span>
  );
};
