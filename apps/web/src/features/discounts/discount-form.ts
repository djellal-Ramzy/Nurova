import type { DiscountDetail, DiscountStatus } from '@nuvora/contracts';
import { couponInputSchema, discountInputSchema, DISCOUNT_LIMITS, type BasketValueType, type CouponInput, type DiscountInput, type DiscountMethod } from '@nuvora/validation';
import type { StatusTone } from '@/components/feedback/status-badge';
import { toLocalInput } from '@/features/call-queue/model';

/** The form of a basket discount, as typed: numbers and dates stay text until sent. Dates are datetime-local values. */
export type DiscountDraft = {
  name: string;
  titleAr: string;
  titleFr: string;
  titleEn: string;
  method: DiscountMethod;
  valueType: BasketValueType;
  value: string;
  maxDiscountAmount: string;
  minSubtotal: string;
  firstOrderOnly: boolean;
  usageLimit: string;
  usageLimitPerCustomer: string;
  priority: string;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
};

export type DiscountField = keyof DiscountDraft;

/** What POST and PATCH /discounts take for a basket discount. */
export type DiscountRequest = { kind: 'basket' } & DiscountInput;

const DEFAULT_PRIORITY = 100;

export const EMPTY_DISCOUNT: DiscountDraft = {
  name: '',
  titleAr: '',
  titleFr: '',
  titleEn: '',
  method: 'code',
  valueType: 'percentage',
  value: '',
  maxDiscountAmount: '',
  minSubtotal: '',
  firstOrderOnly: false,
  usageLimit: '',
  usageLimitPerCustomer: '',
  priority: String(DEFAULT_PRIORITY),
  startsAt: '',
  endsAt: '',
  isActive: true,
};

/** Problems show in the form's order. */
const FIELD_ORDER: readonly DiscountField[] = ['name', 'titleAr', 'titleFr', 'titleEn', 'value', 'maxDiscountAmount', 'minSubtotal', 'usageLimit', 'usageLimitPerCustomer', 'priority', 'startsAt', 'endsAt'];

export const STATUS_TONE: Readonly<Record<DiscountStatus, StatusTone>> = {
  live: 'success',
  scheduled: 'primary',
  ended: 'neutral',
  stopped: 'danger',
  used_up: 'neutral',
};

/** Free shipping has no value: the order's delivery fee is the discount. */
export const showsValue = (valueType: BasketValueType): boolean => valueType !== 'free_shipping';
/** Only a percentage can be capped. */
export const showsCap = (valueType: BasketValueType): boolean => valueType === 'percentage';

const textOf = (value: string | number | null): string => (value === null ? '' : String(Number(value)));
const localOf = (iso: string | null): string => (iso ? toLocalInput(new Date(iso)) : '');

export const draftOfDiscount = (detail: DiscountDetail): DiscountDraft => ({
  name: detail.name,
  titleAr: detail.title.ar,
  titleFr: detail.title.fr ?? '',
  titleEn: detail.title.en ?? '',
  method: detail.method,
  valueType: detail.valueType,
  value: textOf(detail.value),
  maxDiscountAmount: textOf(detail.maxDiscountAmount),
  minSubtotal: textOf(detail.minSubtotal),
  firstOrderOnly: detail.firstOrderOnly,
  usageLimit: textOf(detail.usageLimit),
  usageLimitPerCustomer: textOf(detail.usageLimitPerCustomer),
  priority: String(detail.priority),
  startsAt: localOf(detail.startsAt),
  endsAt: localOf(detail.endsAt),
  isActive: detail.isActive,
});

/** Empty means none; anything else must read as a number (NaN is refused by the schema). */
const numberOf = (raw: string): number | null => (raw.trim() === '' ? null : Number(raw.trim()));

/** A datetime-local value as an ISO instant; an unreadable one is passed on for the schema to refuse. */
export const isoOf = (local: string): string | null => {
  if (local.trim() === '') return null;
  const date = new Date(local);
  return Number.isNaN(date.getTime()) ? local : date.toISOString();
};

const inputOf = (draft: DiscountDraft) => ({
  name: draft.name,
  title: { ar: draft.titleAr, fr: draft.titleFr, en: draft.titleEn },
  method: draft.method,
  valueType: draft.valueType,
  value: showsValue(draft.valueType) ? numberOf(draft.value) : null,
  maxDiscountAmount: showsCap(draft.valueType) ? numberOf(draft.maxDiscountAmount) : null,
  minSubtotal: numberOf(draft.minSubtotal),
  firstOrderOnly: draft.firstOrderOnly,
  usageLimit: numberOf(draft.usageLimit),
  usageLimitPerCustomer: numberOf(draft.usageLimitPerCustomer),
  priority: numberOf(draft.priority) ?? DEFAULT_PRIORITY,
  startsAt: isoOf(draft.startsAt),
  endsAt: isoOf(draft.endsAt),
  isActive: draft.isActive,
});

const FIELD_OF_PATH: Readonly<Record<string, DiscountField>> = { 'title.ar': 'titleAr', 'title.fr': 'titleFr', 'title.en': 'titleEn' };

/** The value and dates checks run even when other fields are wrong, so every problem shows at once. */
const crossChecks = (draft: DiscountDraft): DiscountField[] => {
  const input = inputOf(draft);
  const missingValue = showsValue(draft.valueType) && (input.value === null || (draft.valueType === 'percentage' && input.value > DISCOUNT_LIMITS.maxPercent));
  const backwards = input.startsAt !== null && input.endsAt !== null && new Date(input.startsAt) >= new Date(input.endsAt);
  return [...(missingValue ? ['value' as const] : []), ...(backwards ? ['endsAt' as const] : [])];
};

/** Every field the API would refuse, in the form's order. */
export const discountProblems = (draft: DiscountDraft): DiscountField[] => {
  const parsed = discountInputSchema.safeParse(inputOf(draft));
  const fromSchema = parsed.success ? [] : parsed.error.issues.map((issue) => FIELD_OF_PATH[issue.path.join('.')] ?? (String(issue.path[0]) as DiscountField));
  const found = new Set([...fromSchema, ...crossChecks(draft)]);
  return FIELD_ORDER.filter((field) => found.has(field));
};

/** The body to send, or null while the form has problems. */
export const discountRequestOf = (draft: DiscountDraft): DiscountRequest | null => {
  if (discountProblems(draft).length > 0) return null;
  const parsed = discountInputSchema.safeParse(inputOf(draft));
  return parsed.success ? { kind: 'basket', ...parsed.data } : null;
};

/* Codes ----------------------------------------------------------------- */

export type CodeDraft = { mode: 'generated' | 'typed'; code: string; source: string; usageLimit: string; expiresAt: string };

export const EMPTY_CODE: CodeDraft = { mode: 'generated', code: '', source: '', usageLimit: '', expiresAt: '' };

/** A generated code sends no `code` (the API picks 8 unambiguous characters); a typed one is sent in capitals. Null when invalid. */
export const codeRequestOf = (draft: CodeDraft): CouponInput | null => {
  const parsed = couponInputSchema.safeParse({
    ...(draft.mode === 'typed' ? { code: draft.code } : {}),
    ...(draft.source.trim() ? { source: draft.source } : {}),
    usageLimit: numberOf(draft.usageLimit),
    expiresAt: isoOf(draft.expiresAt),
  });
  return parsed.success ? parsed.data : null;
};
