/**
 * Store settings the owner changes from the back office (Settings).
 *
 * One definition per field — kind, default and limits — shared by the API
 * (which validates and stores) and the admin forms (which render inputs from
 * it). Nothing configurable in the order system is hardcoded elsewhere.
 */

type IntField = { readonly kind: 'int'; readonly default: number; readonly min: number; readonly max: number };
type BooleanField = { readonly kind: 'boolean'; readonly default: boolean };
type EnumField = { readonly kind: 'enum'; readonly default: string; readonly values: readonly string[] };
/** Money in DZD as a decimal string ("15000.00"): never a float. */
type DecimalField = { readonly kind: 'decimal'; readonly default: string; readonly min: string; readonly max: string };
/** The id (UUID) of another record, or null. */
type ReferenceField = { readonly kind: 'reference'; readonly default: null };

export type SettingField = IntField | BooleanField | EnumField | DecimalField | ReferenceField;

const HOURS_PER_DAY = 24;
const MINUTES_PER_HOUR = 60;
const SECONDS_PER_HOUR = 3600;
const DAYS_PER_YEAR = 365;
const ONE = 1;

// --- confirmation (agreed defaults: 72 h expiry, 4 call attempts) ---
const EXPIRY_HOURS = 72;
const EXPIRY_HOURS_MAX_DAYS = 30;
const CALL_ATTEMPTS = 4;
const CALL_ATTEMPTS_MAX = 20;
const CALL_LOCK_MINUTES = 10;
const CALL_LOCK_MINUTES_MAX = 120;
const CALLBACK_REMINDER_MINUTES = 15;
const CALLBACK_REMINDER_MINUTES_MAX = 240;

// --- phone verification ---
const CODE_TTL_MINUTES = 10;
const CODE_ATTEMPTS = 5;
const CODE_ATTEMPTS_MAX = 10;
const RESEND_SECONDS = 60;
const RESEND_SECONDS_MIN = 15;
const SENDS_PER_ORDER = 3;
const SENDS_PER_ORDER_MAX = 10;
const SENDS_PER_PHONE_PER_DAY = 5;
const SENDS_PER_PHONE_PER_DAY_MAX = 50;

// --- auto-confirmation (agreed default: off) ---
const AUTO_MAX_TOTAL = '15000.00';
const AUTO_MAX_TOTAL_CEILING = '10000000.00';
const MIN_DELIVERED_ORDERS = 2;
const MIN_DELIVERED_ORDERS_MAX = 100;

// --- shipping (agreed defaults: 1000 g, rates fresh for 7 days) ---
const DEFAULT_PARCEL_WEIGHT_GRAMS = 1000;
const PARCEL_WEIGHT_GRAMS_MAX = 100_000;
const RATE_MAX_AGE_DAYS = 7;
const RATE_MAX_AGE_DAYS_CEILING = 90;

// --- reports and customers (phase 5) ---
const MIN_SHIPMENTS_FOR_RATE = 10;
const MIN_SHIPMENTS_FOR_RATE_MAX = 1000;
const VIP_MIN_DELIVERED_ORDERS = 3;
const VIP_MIN_DELIVERED_ORDERS_MIN = 2;
const VIP_MIN_DELIVERED_ORDERS_MAX = 100;

// --- privacy (agreed default: 90 days) ---
const RETENTION_DAYS = 90;

export const STORE_SETTINGS = {
  /** Staff confirmation by phone (call queue) and expiry of unconfirmed orders. */
  confirmation: {
    /** Orders still awaiting confirmation after this long are cancelled as unreachable. Confirmed orders never expire. */
    expiryHours: { kind: 'int', default: EXPIRY_HOURS, min: ONE, max: EXPIRY_HOURS_MAX_DAYS * HOURS_PER_DAY },
    /** Unanswered calls before an order is cancelled as unreachable. */
    maxCallAttempts: { kind: 'int', default: CALL_ATTEMPTS, min: ONE, max: CALL_ATTEMPTS_MAX },
    /** How long an order stays with the agent who opened it from the queue. */
    callLockMinutes: { kind: 'int', default: CALL_LOCK_MINUTES, min: ONE, max: CALL_LOCK_MINUTES_MAX },
    /** How early a scheduled callback comes back to the top of the queue. */
    callbackReminderMinutes: { kind: 'int', default: CALLBACK_REMINDER_MINUTES, min: 0, max: CALLBACK_REMINDER_MINUTES_MAX },
  },
  /** One-time code sent to the customer's phone. Needs an SMS or WhatsApp provider. */
  phone_verification: {
    mode: { kind: 'enum', default: 'off', values: ['off', 'optional', 'required_for_risk'] },
    riskThreshold: { kind: 'enum', default: 'medium', values: ['medium', 'high'] },
    codeTtlMinutes: { kind: 'int', default: CODE_TTL_MINUTES, min: ONE, max: MINUTES_PER_HOUR },
    maxAttempts: { kind: 'int', default: CODE_ATTEMPTS, min: ONE, max: CODE_ATTEMPTS_MAX },
    resendSeconds: { kind: 'int', default: RESEND_SECONDS, min: RESEND_SECONDS_MIN, max: SECONDS_PER_HOUR },
    maxSendsPerOrder: { kind: 'int', default: SENDS_PER_ORDER, min: ONE, max: SENDS_PER_ORDER_MAX },
    maxSendsPerPhonePerDay: { kind: 'int', default: SENDS_PER_PHONE_PER_DAY, min: ONE, max: SENDS_PER_PHONE_PER_DAY_MAX },
  },
  /** Confirms qualifying orders without a call. Never cancels, never clears a hold. */
  auto_confirmation: {
    enabled: { kind: 'boolean', default: false },
    maxTotal: { kind: 'decimal', default: AUTO_MAX_TOTAL, min: '0.00', max: AUTO_MAX_TOTAL_CEILING },
    maxRiskLevel: { kind: 'enum', default: 'low', values: ['low'] },
    minDeliveredOrders: { kind: 'int', default: MIN_DELIVERED_ORDERS, min: 0, max: MIN_DELIVERED_ORDERS_MAX },
    requirePhoneVerified: { kind: 'boolean', default: false },
  },
  /** Store-wide shipping options. The default provider is a property of the connection itself. */
  shipping: {
    customerSelectsProvider: { kind: 'boolean', default: false },
    /** Used for every variant without its own weight; orders flag when it was used. */
    defaultParcelWeightGrams: { kind: 'int', default: DEFAULT_PARCEL_WEIGHT_GRAMS, min: ONE, max: PARCEL_WEIGHT_GRAMS_MAX },
    /** Provider-synchronised rates older than this are hidden from checkout until the next successful sync. */
    rateMaxAgeHours: { kind: 'int', default: RATE_MAX_AGE_DAYS * HOURS_PER_DAY, min: ONE, max: RATE_MAX_AGE_DAYS_CEILING * HOURS_PER_DAY },
  },
  /** Dashboard and reports. */
  reports: {
    /** A wilaya's delivery rate is shown once it has at least this many finished shipments in the period. */
    minShipmentsForRate: { kind: 'int', default: MIN_SHIPMENTS_FOR_RATE, min: ONE, max: MIN_SHIPMENTS_FOR_RATE_MAX },
  },
  /** Customer segments in the back office. */
  customers: {
    /** Delivered orders from which a customer counts as VIP. */
    vipMinDeliveredOrders: { kind: 'int', default: VIP_MIN_DELIVERED_ORDERS, min: VIP_MIN_DELIVERED_ORDERS_MIN, max: VIP_MIN_DELIVERED_ORDERS_MAX },
  },
  privacy: {
    /** Keep a keyed hash of the customer's IP on orders (fraud checks); never the IP itself. */
    storeIpHash: { kind: 'boolean', default: true },
    /** Applies only while storeIpHash is on. */
    ipHashRetentionDays: { kind: 'int', default: RETENTION_DAYS, min: ONE, max: DAYS_PER_YEAR },
    userAgentRetentionDays: { kind: 'int', default: RETENTION_DAYS, min: ONE, max: DAYS_PER_YEAR },
  },
  /** Customer messages by SMS / WhatsApp. Off until a provider is selected and connected. */
  notifications: {
    smsEnabled: { kind: 'boolean', default: false },
    smsConnectionId: { kind: 'reference', default: null },
    whatsappEnabled: { kind: 'boolean', default: false },
    whatsappConnectionId: { kind: 'reference', default: null },
  },
} as const satisfies Record<string, Record<string, SettingField>>;

export type SettingsDefinitions = typeof STORE_SETTINGS;
export type SettingsNamespace = keyof SettingsDefinitions;
export const SETTINGS_NAMESPACES = Object.keys(STORE_SETTINGS) as SettingsNamespace[];

export const isSettingsNamespace = (value: string): value is SettingsNamespace => (SETTINGS_NAMESPACES as string[]).includes(value);

type ValueOfField<F> = F extends { kind: 'int' }
  ? number
  : F extends { kind: 'boolean' }
    ? boolean
    : F extends { kind: 'enum'; values: readonly (infer V)[] }
      ? V
      : F extends { kind: 'decimal' }
        ? string
        : F extends { kind: 'reference' }
          ? string | null
          : never;

export type SettingsValues<N extends SettingsNamespace> = { -readonly [K in keyof SettingsDefinitions[N]]: ValueOfField<SettingsDefinitions[N][K]> };

export type SettingsResponse<N extends SettingsNamespace = SettingsNamespace> = {
  namespace: N;
  values: SettingsValues<N>;
  /** Last change, or null when every value is still the default. */
  updatedAt: string | null;
};

/** PUT /settings/:namespace body: any subset of the namespace's fields. */
export type SettingsUpdateRequest<N extends SettingsNamespace = SettingsNamespace> = Partial<SettingsValues<N>>;

/** 400 `invalid_settings`: one message per field. */
export type SettingsFieldErrors = Record<string, string>;
