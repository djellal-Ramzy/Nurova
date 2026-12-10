import type { PublicSection } from '@nuvora/contracts';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';

export type SectionOf<K extends PublicSection['kind']> = Extract<PublicSection, { kind: K }>;

/** What every storefront section receives: its content and the page's context. */
export type SectionProps<K extends PublicSection['kind']> = {
  section: SectionOf<K>;
  locale: Locale;
  t: Dictionary;
  storeOpen: boolean;
  /** The id of the section's heading, unique on the page. */
  headingId: string;
};
