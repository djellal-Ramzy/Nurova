import type { CampaignDetail } from '@nuvora/contracts';
import { campaignInputSchema, DISCOUNT_LIMITS, type CampaignInput, type CampaignTarget, type CampaignValueType } from '@nuvora/validation';
import { toLocalInput } from '@/features/call-queue/model';
import { slugify } from '@/features/products/editor/slug';
import { isoOf } from './discount-form';

/** The form of a seasonal campaign, as typed. Dates are datetime-local values and both are required. */
export type CampaignDraft = {
  name: string;
  titleAr: string;
  titleFr: string;
  titleEn: string;
  slug: string;
  valueType: CampaignValueType;
  value: string;
  target: CampaignTarget;
  categoryIds: string[];
  productIds: string[];
  startsAt: string;
  endsAt: string;
  showCountdown: boolean;
  isActive: boolean;
};

export type CampaignField = keyof CampaignDraft;

/** What POST and PATCH /discounts take for a campaign. */
export type CampaignRequest = { kind: 'campaign' } & CampaignInput;

export const EMPTY_CAMPAIGN: CampaignDraft = {
  name: '',
  titleAr: '',
  titleFr: '',
  titleEn: '',
  slug: '',
  valueType: 'percentage',
  value: '',
  target: 'store',
  categoryIds: [],
  productIds: [],
  startsAt: '',
  endsAt: '',
  showCountdown: true,
  isActive: true,
};

/** The fields that can be wrong, in the form's order. */
export const CAMPAIGN_PROBLEM_FIELDS = ['name', 'titleAr', 'titleFr', 'titleEn', 'slug', 'value', 'categoryIds', 'productIds', 'startsAt', 'endsAt'] as const satisfies readonly CampaignField[];
export type CampaignProblem = (typeof CAMPAIGN_PROBLEM_FIELDS)[number];
const FIELD_OF_PATH: Readonly<Record<string, CampaignProblem>> = { 'title.ar': 'titleAr', 'title.fr': 'titleFr', 'title.en': 'titleEn' };

export const draftOfCampaign = (detail: CampaignDetail): CampaignDraft => ({
  name: detail.name,
  titleAr: detail.title.ar,
  titleFr: detail.title.fr ?? '',
  titleEn: detail.title.en ?? '',
  slug: detail.slug,
  valueType: detail.valueType,
  value: String(Number(detail.value)),
  target: detail.target,
  categoryIds: detail.categoryIds,
  productIds: detail.productIds,
  startsAt: toLocalInput(new Date(detail.startsAt)),
  endsAt: toLocalInput(new Date(detail.endsAt)),
  showCountdown: detail.showCountdown,
  isActive: detail.isActive,
});

/** The page address offered while the field is empty: from the French, then English title, then the name (Arabic gives none). */
export const suggestedSlug = (draft: Pick<CampaignDraft, 'titleFr' | 'titleEn' | 'name'>): string =>
  [draft.titleFr, draft.titleEn, draft.name].map(slugify).find((slug) => slug !== '') ?? '';

const numberOf = (raw: string): number => (raw.trim() === '' ? Number.NaN : Number(raw.trim()));

/** Only the list of the chosen target travels: the other one would be ignored, so it is not sent. */
const inputOf = (draft: CampaignDraft) => ({
  name: draft.name,
  title: { ar: draft.titleAr, fr: draft.titleFr, en: draft.titleEn },
  slug: draft.slug,
  valueType: draft.valueType,
  value: numberOf(draft.value),
  target: draft.target,
  ...(draft.target === 'categories' ? { categoryIds: draft.categoryIds } : {}),
  ...(draft.target === 'products' ? { productIds: draft.productIds } : {}),
  startsAt: isoOf(draft.startsAt),
  endsAt: isoOf(draft.endsAt),
  showCountdown: draft.showCountdown,
  isActive: draft.isActive,
});

/** Checks that run even when other fields are wrong (the schema skips its refinements then), so every problem shows at once. */
const crossChecks = (draft: CampaignDraft): CampaignProblem[] => {
  const input = inputOf(draft);
  const value = input.value;
  const badValue = !(value > 0) || (draft.valueType === 'percentage' && value > DISCOUNT_LIMITS.maxCampaignPercent);
  const backwards = input.startsAt !== null && input.endsAt !== null && new Date(input.startsAt) >= new Date(input.endsAt);
  return [
    ...(badValue ? ['value' as const] : []),
    ...(input.startsAt === null ? ['startsAt' as const] : []),
    ...(input.endsAt === null || backwards ? ['endsAt' as const] : []),
    ...(draft.target === 'categories' && draft.categoryIds.length === 0 ? ['categoryIds' as const] : []),
    ...(draft.target === 'products' && draft.productIds.length === 0 ? ['productIds' as const] : []),
  ];
};

export const campaignProblems = (draft: CampaignDraft): CampaignProblem[] => {
  const parsed = campaignInputSchema.safeParse(inputOf(draft));
  const fromSchema = parsed.success ? [] : parsed.error.issues.map((issue) => FIELD_OF_PATH[issue.path.join('.')] ?? String(issue.path[0]));
  const found = new Set<string>([...fromSchema, ...crossChecks(draft)]);
  return CAMPAIGN_PROBLEM_FIELDS.filter((field) => found.has(field));
};

export const campaignRequestOf = (draft: CampaignDraft): CampaignRequest | null => {
  if (campaignProblems(draft).length > 0) return null;
  const parsed = campaignInputSchema.safeParse(inputOf(draft));
  return parsed.success ? { kind: 'campaign', ...parsed.data } : null;
};
