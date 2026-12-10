import type { PublicCta } from '@nuvora/contracts';
import { ArrowRightIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Locale } from '@/i18n/config';
import { ctaVisible, hrefFor } from '../home-layout';

type CtaLinkProps = {
  cta: PublicCta | null;
  locale: Locale;
  storeOpen: boolean;
  className: string;
  /** Adds the reading-direction arrow after the label. */
  arrow?: boolean;
};

/**
 * A call to action from content: localized, and left out while it points
 * into a catalogue that is not open yet.
 */
export const CtaLink = ({ cta, locale, storeOpen, className, arrow = false }: CtaLinkProps): ReactNode => {
  if (!cta || !ctaVisible(cta.href, storeOpen)) return null;
  return (
    <Link href={hrefFor(locale, cta.href)} className={className}>
      {cta.label}
      {arrow ? <ArrowRightIcon data-icon="inline-end" aria-hidden className="rtl:rotate-180" /> : null}
    </Link>
  );
};
