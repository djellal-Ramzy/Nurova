import type { AdminSection, ContentCampaignOption } from '@nuvora/contracts';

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

/** The campaign a spotlight shows, named once the campaign options have loaded; empty otherwise. */
const campaignName = (section: AdminSection, campaigns: readonly ContentCampaignOption[]): string => {
  const { config } = section;
  if (section.kind !== 'campaign_spotlight' || !isRecord(config)) return '';
  return campaigns.find((campaign) => campaign.id === config.campaignId)?.name ?? '';
};

/**
 * The section's Arabic title, used to tell rows apart. A spotlight without a title of its own
 * is named after its campaign; empty when there is nothing to show yet.
 */
export const sectionHeadline = (section: AdminSection, campaigns: readonly ContentCampaignOption[] = []): string => {
  const title = isRecord(section.config) ? section.config.title : undefined;
  const arabic = isRecord(title) ? title.ar : undefined;
  if (typeof arabic === 'string' && arabic) return arabic;
  return campaignName(section, campaigns);
};
