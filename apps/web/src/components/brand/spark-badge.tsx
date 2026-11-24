import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

const SPARK_PATH = 'M44 5Q44 13 52 13Q44 13 44 21Q44 13 36 13Q44 13 44 5Z';

/**
 * The design system's "new" badge: dawn fill, on-dawn text and the nova spark.
 * Reserved for what is new or about to open; at most one per card or section.
 */
export const SparkBadge = ({ children, className }: { children: ReactNode; className?: string }): ReactNode => (
  <span
    className={cn(
      'inline-flex h-6 w-fit items-center gap-1.5 rounded-sm bg-dawn px-2 text-xs font-semibold tracking-[0.01em] text-on-dawn',
      className,
    )}
  >
    <svg viewBox="36 5 16 16" className="size-2.5" aria-hidden>
      <path d={SPARK_PATH} fill="currentColor" />
    </svg>
    {children}
  </span>
);
