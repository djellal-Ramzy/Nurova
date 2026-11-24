import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * The Nuvora logo, drawn inline. Geometry and colours are copied exactly from
 * the design system's Logo component (components/bundle.js): a monoline N with
 * a dawn "nova spark", and the custom-drawn lowercase wordmark.
 * Never retype "nuvora" in a font to imitate the wordmark.
 */

const N_PATH = 'M16 48V16L44 48V30';
const SPARK_PATH = 'M44 5Q44 13 52 13Q44 13 44 21Q44 13 36 13Q44 13 44 5Z';
const WORDMARK_PATH =
  'M3 11V37M3 21A10 10 0 0 1 23 21V37M35 11V27A10 10 0 0 0 55 27V11M55 11V37M67 11L78 37L89 11' +
  'M114 11A13 13 0 1 1 113.99 11M139 37V22A11 11 0 0 1 150 11H153M173 11A13 13 0 1 1 172.99 11M186 11V37';

/** Artboard sizes of each lockup, from the design system. */
const SYMBOL_GRID = 64;
const WORDMARK_WIDTH = 189;
const WORDMARK_HEIGHT = 48;
const HORIZONTAL_WIDTH = 284;
const STACKED_WIDTH = 200;
const STACKED_HEIGHT = 150;
const SYMBOL_STROKE = 9;
const WORDMARK_STROKE = 6;
const DEFAULT_HEIGHT = 32;

const BRAND = { spruce: '#0F1D1C', bone: '#F5F1E9', dawn: '#F0A23B', aurora: '#0B6E62' } as const;

export type LogoVariant = 'horizontal' | 'stacked' | 'symbol' | 'wordmark';
/** color: light grounds · reversed: dark grounds · aurora: symbol on light · mono: inherits `color`. */
export type LogoTone = 'color' | 'reversed' | 'aurora' | 'mono';

type Inks = { ink: string; spark: string };

const INKS: Readonly<Record<LogoTone, Inks>> = {
  color: { ink: BRAND.spruce, spark: BRAND.dawn },
  reversed: { ink: BRAND.bone, spark: BRAND.dawn },
  aurora: { ink: BRAND.aurora, spark: BRAND.dawn },
  mono: { ink: 'currentColor', spark: 'currentColor' },
};

const Symbol = ({ inks, transform }: { inks: Inks; transform?: string }): ReactNode => (
  <g transform={transform}>
    <path
      d={N_PATH}
      fill="none"
      stroke={inks.ink}
      strokeWidth={SYMBOL_STROKE}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d={SPARK_PATH} fill={inks.spark} />
  </g>
);

const Wordmark = ({ inks, transform }: { inks: Inks; transform?: string }): ReactNode => (
  <path
    d={WORDMARK_PATH}
    transform={transform}
    fill="none"
    stroke={inks.ink}
    strokeWidth={WORDMARK_STROKE}
    strokeLinecap="round"
    strokeLinejoin="round"
  />
);

type Layout = { width: number; height: number; render: (inks: Inks) => ReactNode };

const LAYOUTS: Readonly<Record<LogoVariant, Layout>> = {
  symbol: { width: SYMBOL_GRID, height: SYMBOL_GRID, render: (inks) => <Symbol inks={inks} /> },
  wordmark: { width: WORDMARK_WIDTH, height: WORDMARK_HEIGHT, render: (inks) => <Wordmark inks={inks} /> },
  horizontal: {
    width: HORIZONTAL_WIDTH,
    height: SYMBOL_GRID,
    render: (inks) => (
      <>
        <Symbol inks={inks} />
        <Wordmark inks={inks} transform="translate(64 4.4) scale(1.15)" />
      </>
    ),
  },
  stacked: {
    width: STACKED_WIDTH,
    height: STACKED_HEIGHT,
    render: (inks) => (
      <>
        <Symbol inks={inks} transform="translate(60 0) scale(1.25)" />
        <Wordmark inks={inks} transform="translate(5.5 92)" />
      </>
    ),
  },
};

type LogoProps = {
  variant?: LogoVariant;
  tone?: LogoTone;
  /** Height in px. Minimums: horizontal 20, symbol 16, wordmark 14. */
  size?: number;
  label?: string;
  className?: string;
};

export const Logo = ({
  variant = 'horizontal',
  tone = 'color',
  size = DEFAULT_HEIGHT,
  label = 'Nuvora',
  className,
}: LogoProps): ReactNode => {
  const layout = LAYOUTS[variant];
  return (
    <svg
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      height={size}
      width={Math.round((size * layout.width) / layout.height)}
      role="img"
      aria-label={label}
      className={cn('block shrink-0', className)}
    >
      {layout.render(INKS[tone])}
    </svg>
  );
};

/**
 * Picks the tone from the active theme with CSS only (no hydration flash):
 * the colour logo on light surfaces, the reversed logo on dark ones.
 */
export const ThemedLogo = ({ className, ...props }: Omit<LogoProps, 'tone'>): ReactNode => (
  <>
    <Logo {...props} tone="color" className={cn('dark:hidden', className)} />
    <Logo {...props} tone="reversed" className={cn('hidden dark:block', className)} />
  </>
);

type LogoLinkProps = Omit<LogoProps, 'label' | 'tone'> & {
  href: string;
  /** Accessible name of the link, e.g. "Home". The logo itself reads "Nuvora". */
  label: string;
  /** "auto" follows the theme; a fixed tone is for brand grounds (spruce footer, aurora tile). */
  tone?: LogoTone | 'auto';
  /** Below 480px wide the header collapses the lockup to the symbol (design system rule). */
  collapseOnMobile?: boolean;
};

export const LogoLink = ({ href, label, tone = 'auto', collapseOnMobile = false, className, ...props }: LogoLinkProps): ReactNode => {
  const render = (variant: LogoVariant | undefined, extra?: string): ReactNode =>
    tone === 'auto' ? (
      <ThemedLogo {...props} variant={variant} className={extra} />
    ) : (
      <Logo {...props} variant={variant} tone={tone} className={extra} />
    );

  return (
    <Link href={href} aria-label={label} className={cn('inline-flex shrink-0 items-center rounded-md', className)}>
      {collapseOnMobile ? (
        <>
          <span className="contents max-[479px]:hidden">{render(props.variant)}</span>
          <span className="contents min-[480px]:hidden">{render('symbol')}</span>
        </>
      ) : (
        render(props.variant)
      )}
    </Link>
  );
};
