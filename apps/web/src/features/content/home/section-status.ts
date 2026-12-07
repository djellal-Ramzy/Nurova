import type { AdminSection } from '@nuvora/contracts';

export type SectionStatus = 'live' | 'hidden' | 'scheduled' | 'ended';

const timeOf = (iso: string | null): number | null => (iso === null ? null : new Date(iso).getTime());

/**
 * What customers see of a section right now. The window is half-open: a
 * section is live from `startsAt` included until `endsAt` excluded, the same
 * rule the public homepage applies.
 */
export const sectionStatus = (section: AdminSection, now: Date): SectionStatus => {
  if (!section.isActive) return 'hidden';
  const time = now.getTime();
  const starts = timeOf(section.startsAt);
  if (starts !== null && time < starts) return 'scheduled';
  const ends = timeOf(section.endsAt);
  if (ends !== null && time >= ends) return 'ended';
  return 'live';
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** The section's Arabic title, used to tell rows apart; empty when the config has none. */
export const sectionHeadline = (section: AdminSection): string => {
  const title = isRecord(section.config) ? section.config.title : undefined;
  const arabic = isRecord(title) ? title.ar : undefined;
  return typeof arabic === 'string' ? arabic : '';
};
