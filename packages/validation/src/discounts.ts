import { z } from 'zod';

/** Codes are stored upper-case: "AMINA10", "EID-2026", "VIP_5". https://regex101.com/r/4uX2pQ/1 */
export const COUPON_CODE_PATTERN = /^[A-Z0-9_-]{3,32}$/;
/** Campaign page address: "eid", "back-to-school-2026". https://regex101.com/r/8cJmQe/1 */
export const CAMPAIGN_SLUG_PATTERN = /^[a-z0-9-]{2,60}$/;
/** Generated codes avoid letters and digits people confuse (0/O, 1/I/L). */
export const GENERATED_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const GENERATED_CODE_LENGTH = 8;

export const BASKET_VALUE_TYPES = ['percentage', 'fixed_amount', 'free_shipping'] as const;
export type BasketValueType = (typeof BASKET_VALUE_TYPES)[number];
export const CAMPAIGN_VALUE_TYPES = ['percentage', 'fixed_amount'] as const;
export type CampaignValueType = (typeof CAMPAIGN_VALUE_TYPES)[number];
export const DISCOUNT_METHODS = ['code', 'automatic'] as const;
export type DiscountMethod = (typeof DISCOUNT_METHODS)[number];
export const CAMPAIGN_TARGETS = ['store', 'categories', 'products'] as const;
export type CampaignTarget = (typeof CAMPAIGN_TARGETS)[number];

const NAME_MAX = 120;
const SOURCE_MAX = 80;
const PERCENT_MAX = 100;
const CAMPAIGN_PERCENT_MAX = 90;
const AMOUNT_MAX = 10_000_000;
const PRIORITY_MAX = 1000;
const TARGETS_MAX = 500;

export const DISCOUNT_LIMITS = {
  name: NAME_MAX,
  title: NAME_MAX,
  source: SOURCE_MAX,
  maxPercent: PERCENT_MAX,
  maxCampaignPercent: CAMPAIGN_PERCENT_MAX,
  maxAmount: AMOUNT_MAX,
  maxPriority: PRIORITY_MAX,
  maxTargets: TARGETS_MAX,
} as const;

/** What staff type: spaces around are ignored, letters become capitals. */
export const normalizeCouponCode = (raw: string): string => raw.trim().toUpperCase();

const money = z.number().positive().max(DISCOUNT_LIMITS.maxAmount);
const optionalMoney = money.nullable().optional();
const optionalCount = z.number().int().positive().nullable().optional();
const optionalDate = z.iso.datetime().nullable().optional();
/** A title in the other languages may be absent, empty or null (the detail answers null): all mean "none". */
const otherTitle = z
  .string()
  .trim()
  .max(DISCOUNT_LIMITS.title)
  .nullable()
  .optional()
  .transform((value) => value || null);
const titleText = z.object({ ar: z.string().trim().min(1).max(DISCOUNT_LIMITS.title), fr: otherTitle, en: otherTitle });
const name = z.string().trim().min(1).max(DISCOUNT_LIMITS.name);

const endsAfterStart = (value: { startsAt?: string | null; endsAt?: string | null }): boolean =>
  !value.startsAt || !value.endsAt || new Date(value.startsAt) < new Date(value.endsAt);
const DATES_ISSUE = { message: 'The end must come after the start', path: ['endsAt'] };

/** A basket discount: one code or automatic reduction on the whole order. */
export const discountInputSchema = z
  .object({
    name,
    title: titleText,
    method: z.enum(DISCOUNT_METHODS),
    valueType: z.enum(BASKET_VALUE_TYPES),
    value: optionalMoney,
    maxDiscountAmount: optionalMoney,
    minSubtotal: optionalMoney,
    firstOrderOnly: z.boolean().optional(),
    usageLimit: optionalCount,
    usageLimitPerCustomer: optionalCount,
    priority: z.number().int().min(0).max(DISCOUNT_LIMITS.maxPriority).optional(),
    startsAt: optionalDate,
    endsAt: optionalDate,
    isActive: z.boolean().optional(),
  })
  .refine((value) => value.valueType === 'free_shipping' || typeof value.value === 'number', { message: 'Enter a value', path: ['value'] })
  .refine((value) => value.valueType !== 'percentage' || (value.value ?? 0) <= DISCOUNT_LIMITS.maxPercent, { message: 'At most 100%', path: ['value'] })
  .refine(endsAfterStart, DATES_ISSUE);
export type DiscountInput = z.infer<typeof discountInputSchema>;

const targetIds = z.array(z.uuid()).max(DISCOUNT_LIMITS.maxTargets);

/** A seasonal campaign: a dated price cut per item on the store, categories or products. */
export const campaignInputSchema = z
  .object({
    name,
    title: titleText,
    slug: z.string().trim().regex(CAMPAIGN_SLUG_PATTERN),
    valueType: z.enum(CAMPAIGN_VALUE_TYPES),
    value: money,
    target: z.enum(CAMPAIGN_TARGETS),
    categoryIds: targetIds.optional(),
    productIds: targetIds.optional(),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    showCountdown: z.boolean().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => value.valueType !== 'percentage' || value.value <= DISCOUNT_LIMITS.maxCampaignPercent, { message: 'At most 90%', path: ['value'] })
  .refine((value) => value.target !== 'categories' || (value.categoryIds?.length ?? 0) > 0, { message: 'Choose at least one category', path: ['categoryIds'] })
  .refine((value) => value.target !== 'products' || (value.productIds?.length ?? 0) > 0, { message: 'Choose at least one product', path: ['productIds'] })
  .refine(endsAfterStart, DATES_ISSUE);
export type CampaignInput = z.infer<typeof campaignInputSchema>;

/** A code of a code discount; without `code` the API generates one. */
export const couponInputSchema = z.object({
  code: z
    .string()
    .transform(normalizeCouponCode)
    .pipe(z.string().regex(COUPON_CODE_PATTERN))
    .optional(),
  source: z.string().trim().max(DISCOUNT_LIMITS.source).optional(),
  usageLimit: optionalCount,
  expiresAt: optionalDate,
});
export type CouponInput = z.infer<typeof couponInputSchema>;

/** Changes to an existing code; the code itself never changes (orders keep it). */
export const couponUpdateSchema = z.object({
  isActive: z.boolean().optional(),
  source: z.string().trim().max(DISCOUNT_LIMITS.source).nullable().optional(),
  usageLimit: optionalCount,
  expiresAt: optionalDate,
});
export type CouponUpdate = z.infer<typeof couponUpdateSchema>;

export type DiscountParseIssue = { path: string; message: string };
export type DiscountParsed<T> = { ok: true; value: T } | { ok: false; issues: DiscountParseIssue[] };

const parseWith = <T>(schema: z.ZodType<T>, input: unknown): DiscountParsed<T> => {
  const result = schema.safeParse(input);
  if (result.success) return { ok: true, value: result.data };
  return { ok: false, issues: result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })) };
};

/** A create or edit body of the back office: `kind` says which schema applies. */
export type DiscountBody = { kind: 'basket'; input: DiscountInput } | { kind: 'campaign'; input: CampaignInput };

export const parseDiscountBody = (body: unknown): DiscountParsed<DiscountBody> => {
  const kind = typeof body === 'object' && body !== null ? (body as { kind?: unknown }).kind : undefined;
  if (kind === 'basket') {
    const parsed = parseWith(discountInputSchema, body);
    return parsed.ok ? { ok: true, value: { kind, input: parsed.value } } : parsed;
  }
  if (kind === 'campaign') {
    const parsed = parseWith(campaignInputSchema, body);
    return parsed.ok ? { ok: true, value: { kind, input: parsed.value } } : parsed;
  }
  return { ok: false, issues: [{ path: 'kind', message: 'Choose basket or campaign' }] };
};

export const parseCouponInput = (body: unknown): DiscountParsed<CouponInput> => parseWith(couponInputSchema, body);
export const parseCouponUpdate = (body: unknown): DiscountParsed<CouponUpdate> => parseWith(couponUpdateSchema, body);
