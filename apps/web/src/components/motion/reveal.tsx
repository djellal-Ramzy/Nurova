'use client';

import { motion, useReducedMotion, useScroll, useTransform, type Variants } from 'motion/react';
import { useRef, type CSSProperties, type ReactNode } from 'react';

/**
 * The storefront's motion vocabulary, built on Motion (motion/react).
 *
 * Every enter is the same gesture: opacity 0→1, a 12–16px rise and a 4px blur
 * that clears, on a soft "out" curve with no overshoot. Groups stagger their
 * children by ~90ms, titles by ~70ms per word. Under prefers-reduced-motion
 * everything renders in its final state.
 */

/** Cubic-bezier control points of a soft "out" curve (matches nova-mark). */
const EASE_X1 = 0.22;
const EASE_X2 = 0.36;
const EASE_OUT = [EASE_X1, 1, EASE_X2, 1] as const;
const ENTER_SECONDS = 0.6;
const RISE_PX = 16;
const BLUR = 'blur(4px)';
const GROUP_STAGGER = 0.09;
const WORD_STAGGER = 0.07;
/** Start revealing a little before the element is fully on screen. */
const VIEWPORT = { once: true, margin: '0px 0px -12% 0px' } as const;

const itemVariants: Variants = {
  hidden: { opacity: 0, y: RISE_PX, filter: BLUR },
  shown: { opacity: 1, y: 0, filter: 'blur(0px)', transition: { duration: ENTER_SECONDS, ease: EASE_OUT } },
};

const groupVariants = (delay: number, stagger: number): Variants => ({
  hidden: {},
  shown: { transition: { delayChildren: delay, staggerChildren: stagger } },
});

const TAGS = { div: motion.div, section: motion.section, ul: motion.ul, ol: motion.ol, li: motion.li, p: motion.p } as const;
type Tag = keyof typeof TAGS;

type RevealProps = {
  children: ReactNode;
  as?: Tag;
  className?: string;
  style?: CSSProperties;
  /** Seconds before the reveal starts. */
  delay?: number;
  /** Play on mount (above the fold) instead of when scrolled into view. */
  immediate?: boolean;
  id?: string;
  'aria-labelledby'?: string;
};

/** One block that rises into place, on mount or when scrolled into view. */
export const Reveal = ({ as = 'div', delay = 0, immediate = false, children, ...rest }: RevealProps): ReactNode => {
  const reduceMotion = useReducedMotion();
  const Tag = TAGS[as];
  if (reduceMotion) return <Tag {...rest}>{children}</Tag>;

  const trigger = immediate ? { animate: 'shown' } : { whileInView: 'shown', viewport: VIEWPORT };
  return (
    <Tag
      {...rest}
      initial="hidden"
      {...trigger}
      variants={{ hidden: itemVariants.hidden, shown: { ...itemVariants.shown, transition: { duration: ENTER_SECONDS, ease: EASE_OUT, delay } } }}
    >
      {children}
    </Tag>
  );
};

type RevealGroupProps = RevealProps & { stagger?: number };

/** A container whose RevealItem children enter one after another. */
export const RevealGroup = ({
  as = 'div',
  delay = 0,
  stagger = GROUP_STAGGER,
  immediate = false,
  children,
  ...rest
}: RevealGroupProps): ReactNode => {
  const reduceMotion = useReducedMotion();
  const Tag = TAGS[as];
  if (reduceMotion) return <Tag {...rest}>{children}</Tag>;

  const trigger = immediate ? { animate: 'shown' } : { whileInView: 'shown', viewport: VIEWPORT };
  return (
    <Tag {...rest} initial="hidden" {...trigger} variants={groupVariants(delay, stagger)}>
      {children}
    </Tag>
  );
};

/** A child of RevealGroup; it inherits the group's timing. */
export const RevealItem = ({ as = 'div', children, ...rest }: Omit<RevealProps, 'delay' | 'immediate'>): ReactNode => {
  const reduceMotion = useReducedMotion();
  const Tag = TAGS[as];
  if (reduceMotion) return <Tag {...rest}>{children}</Tag>;
  return (
    <Tag {...rest} variants={itemVariants}>
      {children}
    </Tag>
  );
};

/**
 * A heading whose words rise in one after another. Splitting happens on
 * spaces only, so Arabic letters stay joined inside each word. Screen readers
 * get the sentence once, from the visually hidden copy.
 */
export const WordReveal = ({ text, delay = 0 }: { text: string; delay?: number }): ReactNode => {
  const reduceMotion = useReducedMotion();
  if (reduceMotion) return text;

  const words = text.split(' ');
  return (
    <>
      <span className="sr-only">{text}</span>
      <motion.span aria-hidden initial="hidden" animate="shown" variants={groupVariants(delay, WORD_STAGGER)}>
        {words.map((word, index) => (
          <motion.span key={`${word}-${index}`} variants={itemVariants} className="inline-block whitespace-pre">
            {index < words.length - 1 ? `${word} ` : word}
          </motion.span>
        ))}
      </motion.span>
    </>
  );
};

const PARALLAX_SHIFT = ['0%', '18%'];
/** Resting scale leaves headroom so the drift never shows an edge. */
const ART_REST_SCALE = 1.04;
/** Scale the art enters from, and grows back to as the hero scrolls away. */
const ART_FAR_SCALE = 1.12;
const ART_FADED_OPACITY = 0.35;
const ART_ENTER_SECONDS = 1.4;
const PARALLAX_SCALE = [ART_REST_SCALE, ART_FAR_SCALE];
const PARALLAX_FADE = [1, ART_FADED_OPACITY];

/**
 * Decorative hero layer that drifts down, grows slightly and dims as the hero
 * scrolls away, so the content below appears to slide over it. Transform and
 * opacity only.
 */
export const HeroParallax = ({ children, className }: { children: ReactNode; className?: string }): ReactNode => {
  const ref = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end start'] });
  const y = useTransform(scrollYProgress, [0, 1], PARALLAX_SHIFT);
  const scale = useTransform(scrollYProgress, [0, 1], PARALLAX_SCALE);
  const opacity = useTransform(scrollYProgress, [0, 1], PARALLAX_FADE);

  return (
    <div ref={ref} className={className}>
      {/* Outer layer: the scroll-linked drift. Inner layer: the one-shot entrance. Kept apart so they never fight over the same values. */}
      <motion.div className="absolute inset-0 will-change-transform" style={reduceMotion ? undefined : { y, scale, opacity }}>
        <motion.div
          className="absolute inset-0"
          initial={reduceMotion ? false : { opacity: 0, scale: ART_FAR_SCALE }}
          animate={reduceMotion ? undefined : { opacity: 1, scale: 1, transition: { duration: ART_ENTER_SECONDS, ease: EASE_OUT } }}
        >
          {children}
        </motion.div>
      </motion.div>
    </div>
  );
};
