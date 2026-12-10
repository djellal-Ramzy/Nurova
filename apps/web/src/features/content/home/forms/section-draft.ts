import {
  BANNER_LAYOUTS,
  BANNER_TONES,
  NEW_ARRIVALS_COUNT,
  PRODUCT_RAIL_SOURCES,
  PROMISE_ICONS,
  SECTION_ITEM_LIMITS,
  sectionConfigSchemas,
  type ProductRailSource,
  type PromiseIcon,
  type SectionKind,
} from '@nuvora/validation';
import { fill } from '@/i18n/format';
import type { ContentCopy } from '@/i18n/dictionaries/content/en';

/* Drafts: what the forms edit. Every text has all three languages (empty when
 * unused) and every optional part is present, so inputs are always controlled.
 * `toConfig` turns a draft into what the API stores. */

export type LocalizedDraft = { ar: string; fr: string; en: string };
export type CtaDraft = { label: LocalizedDraft; href: string };
export type ImageDraft = { publicId: string; width: number; height: number; alt: LocalizedDraft } | null;
export type BannerTone = (typeof BANNER_TONES)[number];
export type BannerLayout = (typeof BANNER_LAYOUTS)[number];

/** `category` is a category id, or '' for a plain link tile. */
export type CollectionItemDraft = { category: string; label: LocalizedDraft; note: LocalizedDraft; href: string; image: ImageDraft };
export type StepItemDraft = { title: LocalizedDraft; body: LocalizedDraft };
export type PromiseItemDraft = { icon: PromiseIcon; title: LocalizedDraft; body: LocalizedDraft };

export type SectionDraftMap = {
  hero: { eyebrow: LocalizedDraft; title: LocalizedDraft; lead: LocalizedDraft; primaryCta: CtaDraft; secondaryCta: CtaDraft; image: ImageDraft };
  collections: { title: LocalizedDraft; items: CollectionItemDraft[] };
  categories: { title: LocalizedDraft };
  new_arrivals: { title: LocalizedDraft; count: number };
  steps: { title: LocalizedDraft; items: StepItemDraft[] };
  promises: { title: LocalizedDraft; items: PromiseItemDraft[] };
  help_cta: { title: LocalizedDraft; body: LocalizedDraft; primaryCta: CtaDraft; secondaryCta: CtaDraft };
  banner: {
    eyebrow: LocalizedDraft;
    title: LocalizedDraft;
    body: LocalizedDraft;
    cta: CtaDraft;
    image: ImageDraft;
    mobileImage: ImageDraft;
    tone: BannerTone;
    layout: BannerLayout;
  };
  /** `campaignId` is '' until a campaign is picked. */
  campaign_spotlight: { campaignId: string; title: LocalizedDraft; count: number };
  /** `categoryId` is '' until a category is picked; `productIds` only counts for a picked row. */
  product_rail: { title: LocalizedDraft; source: ProductRailSource; categoryId: string; productIds: string[]; count: number; seeAll: boolean };
};
export type SectionDraft<K extends SectionKind = SectionKind> = SectionDraftMap[K];

/** Field path → localized message, e.g. `items.1.title.ar`. */
export type FieldErrors = Record<string, string>;
export type FormsCopy = ContentCopy['forms'];

export const emptyText = (): LocalizedDraft => ({ ar: '', fr: '', en: '' });
export const emptyCta = (): CtaDraft => ({ label: emptyText(), href: '' });
export const emptyImageAlt = emptyText;

const [FIRST_ICON] = PROMISE_ICONS;
const [FIRST_TONE] = BANNER_TONES;
const [FIRST_LAYOUT] = BANNER_LAYOUTS;
const [FIRST_RAIL_SOURCE] = PRODUCT_RAIL_SOURCES;

export const emptyItem = {
  collections: (): CollectionItemDraft => ({ category: '', label: emptyText(), note: emptyText(), href: '', image: null }),
  steps: (): StepItemDraft => ({ title: emptyText(), body: emptyText() }),
  promises: (): PromiseItemDraft => ({ icon: FIRST_ICON, title: emptyText(), body: emptyText() }),
} as const;

/** How many items a list starts with and may hold. */
export const ITEM_LIMITS = SECTION_ITEM_LIMITS;

const repeat = <T,>(count: number, make: () => T): T[] => Array.from({ length: count }, make);

const EMPTY: { [K in SectionKind]: () => SectionDraft<K> } = {
  hero: () => ({ eyebrow: emptyText(), title: emptyText(), lead: emptyText(), primaryCta: emptyCta(), secondaryCta: emptyCta(), image: null }),
  collections: () => ({ title: emptyText(), items: repeat(ITEM_LIMITS.collections.min, emptyItem.collections) }),
  categories: () => ({ title: emptyText() }),
  new_arrivals: () => ({ title: emptyText(), count: NEW_ARRIVALS_COUNT.fallback }),
  steps: () => ({ title: emptyText(), items: repeat(ITEM_LIMITS.steps.min, emptyItem.steps) }),
  promises: () => ({ title: emptyText(), items: repeat(ITEM_LIMITS.promises.min, emptyItem.promises) }),
  help_cta: () => ({ title: emptyText(), body: emptyText(), primaryCta: emptyCta(), secondaryCta: emptyCta() }),
  banner: () => ({
    eyebrow: emptyText(),
    title: emptyText(),
    body: emptyText(),
    cta: emptyCta(),
    image: null,
    mobileImage: null,
    tone: FIRST_TONE,
    layout: FIRST_LAYOUT,
  }),
  campaign_spotlight: () => ({ campaignId: '', title: emptyText(), count: NEW_ARRIVALS_COUNT.fallback }),
  product_rail: () => ({
    title: emptyText(),
    source: FIRST_RAIL_SOURCE,
    categoryId: '',
    productIds: [],
    count: NEW_ARRIVALS_COUNT.fallback,
    seeAll: true,
  }),
};

/** A blank section of this kind, with the fewest items its list allows. */
export const emptyConfig = <K extends SectionKind>(kind: K): SectionDraft<K> => EMPTY[kind]();

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const IMAGE_TEMPLATE = (): NonNullable<ImageDraft> => ({ publicId: '', width: 0, height: 0, alt: emptyText() });

/**
 * Lays stored values over a template of the same shape: missing languages and
 * optional parts keep the template's blanks; lists take every stored item,
 * each laid over the template's first item; a stored image over a blank image.
 */
const overlay = (template: unknown, stored: unknown): unknown => {
  if (stored === undefined || stored === null) return template;
  if (template === null) return isRecord(stored) ? overlay(IMAGE_TEMPLATE(), stored) : template;
  if (Array.isArray(template)) {
    const [itemTemplate] = template as unknown[];
    if (!Array.isArray(stored)) return template;
    // An empty template stands for a list of plain values (ids): keep them as stored.
    return itemTemplate === undefined ? stored : stored.map((item) => overlay(structuredClone(itemTemplate), item));
  }
  if (isRecord(template)) {
    if (!isRecord(stored)) return template;
    return Object.fromEntries(Object.entries(template).map(([key, value]) => [key, overlay(value, stored[key])]));
  }
  return typeof stored === typeof template ? stored : template;
};

/** The stored config of a section as a draft its form can edit. */
export const toDraft = <K extends SectionKind>(kind: K, config: unknown): SectionDraft<K> =>
  overlay(emptyConfig(kind), config) as SectionDraft<K>;

/* Draft → config, guided by the shared schema itself so optional parts are
 * known without a second list: an optional part left entirely blank is dropped. */

type SchemaLike = { safeParse: (value: unknown) => { success: boolean } };
type Wrapper = { unwrap: () => unknown };

const isSchema = (value: unknown): value is SchemaLike => isRecord(value) && typeof value.safeParse === 'function';
const acceptsAbsent = (schema: SchemaLike): boolean => schema.safeParse(undefined).success;

/** The schema under optional/default wrappers. */
const inner = (schema: unknown): unknown =>
  isRecord(schema) && typeof (schema as Wrapper).unwrap === 'function' && !('shape' in schema) && !('element' in schema)
    ? inner((schema as Wrapper).unwrap())
    : schema;

const isBlank = (value: unknown): boolean => {
  if (value === null || value === undefined || value === '') return true;
  if (Array.isArray(value)) return false;
  if (isRecord(value)) return Object.values(value).every(isBlank);
  return false;
};

const clean = (value: unknown, schema: unknown): unknown => {
  if (isSchema(schema) && acceptsAbsent(schema) && isBlank(value)) return undefined;
  const core = inner(schema);
  if (Array.isArray(value) && isRecord(core) && 'element' in core) return value.map((item) => clean(item, core.element));
  if (isRecord(value) && isRecord(core) && isRecord(core.shape)) {
    const shape = core.shape;
    return Object.fromEntries(
      Object.entries(value)
        .map(([key, item]) => [key, clean(item, shape[key])] as const)
        .filter(([, item]) => item !== undefined),
    );
  }
  return value;
};

/** The parts of a rail only some sources own; the schema refuses them on the others. */
const RAIL_OWNED_FIELDS = ['categoryId', 'productIds'] as const;
const RAIL_SOURCE_FIELDS: Readonly<Record<ProductRailSource, readonly string[]>> = {
  best_sellers: [],
  on_sale: [],
  category: ['categoryId'],
  picked: ['productIds'],
};

/** Switching a rail's source clears what belonged to the old one. */
export const withRailSource = (draft: SectionDraft<'product_rail'>, source: ProductRailSource): SectionDraft<'product_rail'> => ({
  ...draft,
  source,
  categoryId: '',
  productIds: [],
});

/** A rail is stored with the fields of its own source only. */
const keepSourceFields = (config: unknown, source: ProductRailSource): unknown => {
  if (!isRecord(config)) return config;
  const foreign = RAIL_OWNED_FIELDS.filter((field) => !RAIL_SOURCE_FIELDS[source].includes(field));
  return Object.fromEntries(Object.entries(config).filter(([key]) => !foreign.some((field) => field === key)));
};

/** What the API stores for this draft; blank optional parts are left out. */
export const toConfig = <K extends SectionKind>(kind: K, draft: SectionDraft<K>): unknown => {
  const config = clean(draft, sectionConfigSchemas[kind]);
  return kind === 'product_rail' ? keepSourceFields(config, (draft as SectionDraft<'product_rail'>).source) : config;
};

/** A validation issue from zod (client) or from the API body (path only). */
export type DraftIssue = {
  path: string;
  code?: string;
  origin?: string;
  minimum?: number | bigint;
  maximum?: number | bigint;
  message?: string;
};

type MessageFor = (issue: DraftIssue, copy: FormsCopy) => string;

const isList = (issue: DraftIssue): boolean => issue.origin === 'array';

/** Messages by zod issue code; any other code (or none, from the API) is "not accepted". */
const MESSAGES: Readonly<Record<string, MessageFor>> = {
  too_small: (issue, copy) => (isList(issue) ? fill(copy.tooFewItems, { min: String(issue.minimum ?? '') }) : copy.required),
  too_big: (issue, copy) => fill(isList(issue) ? copy.tooManyItems : copy.tooLong, { max: String(issue.maximum ?? '') }),
  invalid_format: (_, copy) => copy.hrefInvalid,
  invalid_type: (_, copy) => copy.required,
  // The only custom rule: a tile without a category needs its own name and link.
  custom: (_, copy) => copy.required,
};

/** Fields that are a choice rather than typed text: "required" in the form's own words, whatever zod says. */
const CHOICE_REQUIRED: Readonly<Record<string, (copy: FormsCopy) => string>> = {
  campaignId: (copy) => copy.campaignRequired,
  categoryId: (copy) => copy.categoryRequired,
  productIds: (copy) => copy.productsRequired,
};
const MANY_CODE = 'too_big';

const issueMessage: MessageFor = (issue, copy) => {
  const choice = issue.code === MANY_CODE ? undefined : CHOICE_REQUIRED[issue.path];
  return choice?.(copy) ?? MESSAGES[issue.code ?? '']?.(issue, copy) ?? copy.invalid;
};

/** One message per field path; the first issue of a field wins. */
export const issuesToFieldErrors = (issues: readonly DraftIssue[], copy: FormsCopy): FieldErrors =>
  issues.reduce<FieldErrors>((errors, issue) => (issue.path in errors ? errors : { ...errors, [issue.path]: issueMessage(issue, copy) }), {});

/** Client-side check with the same schema the API applies. */
export const validateDraft = <K extends SectionKind>(kind: K, draft: SectionDraft<K>, copy: FormsCopy): FieldErrors => {
  const result = sectionConfigSchemas[kind].safeParse(toConfig(kind, draft));
  if (result.success) return {};
  return issuesToFieldErrors(
    result.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      code: issue.code,
      origin: 'origin' in issue ? String(issue.origin) : undefined,
      minimum: 'minimum' in issue ? (issue.minimum as number | bigint) : undefined,
      maximum: 'maximum' in issue ? (issue.maximum as number | bigint) : undefined,
    })),
    copy,
  );
};

/** The errors under one path, with that prefix removed (for nested fields). */
export const errorsUnder = (errors: FieldErrors, prefix: string): FieldErrors =>
  Object.fromEntries(
    Object.entries(errors)
      .filter(([path]) => path === prefix || path.startsWith(`${prefix}.`))
      .map(([path, message]) => [path === prefix ? '' : path.slice(prefix.length + 1), message]),
  );

/** What every per-kind form receives. */
export type SectionFormProps<K extends SectionKind> = {
  value: SectionDraft<K>;
  onChange: (next: SectionDraft<K>) => void;
  errors: FieldErrors;
  readOnly?: boolean;
};

/** `set('title')(next)` replaces one field of a draft. */
export const fieldSetter =
  <D extends object>(value: D, onChange: (next: D) => void) =>
  <F extends keyof D>(key: F) =>
  (next: D[F]): void =>
    onChange({ ...value, [key]: next });
