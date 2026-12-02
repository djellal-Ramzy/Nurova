import { createHash } from 'node:crypto';
import { RISK_LEVEL_THRESHOLDS, RISK_RULE_KEYS, type DeliveryMode, type RiskEvidence, type RiskHoldReason, type RiskLevel, type RiskReason, type RiskRuleKey } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';

export type RuleParams = Record<string, number | string>;

/** A rule as stored in risk_rules (weights and parameters are editable by staff). */
export type RiskRuleRow = { key: string; weight: number; params: unknown; isActive: boolean; version: number };

/** Everything the rules look at, loaded beforehand: the engine itself reads nothing. */
export type RiskContext = {
  phoneE164: string;
  phoneAlt: string | null;
  fullName: string;
  addressLine: string | null;
  deliveryMode: DeliveryMode;
  total: string;
  profile: { deliveredOrders: number; refusedOrders: number; cancelledOrders: number; manualOverride: string | null } | null;
  watchlist: { severity: string; reason: string } | null;
  /** Earlier orders from this phone / this IP hash inside the burst window; null when the IP hash is not known. */
  recentOrdersByPhone: number;
  recentOrdersByIp: number | null;
  /** An earlier open order from the same phone inside the duplicate window. */
  duplicateOf: { orderId: string; orderNumber: string } | null;
};

export type RiskResult = {
  score: number;
  level: RiskLevel;
  reasons: RiskReason[];
  rulesetVersion: string;
  hold: RiskHoldReason | null;
  duplicateOfOrderId: string | null;
};

type RuleDefault = { name: string; description: string; weight: number; params: RuleParams };

/**
 * The seeded rules (task B2). Staff may change weights and parameters later;
 * these values are only the starting point and the fallback for a missing or
 * malformed parameter.
 */
const WATCHLISTED_WEIGHT = 60;
const REFUSALS_WEIGHT = 40;
const BURST_WEIGHT = 30;
const DUPLICATE_WEIGHT = 20;
const CANCELLATIONS_WEIGHT = 15;
const HIGH_VALUE_WEIGHT = 20;
const LANDLINE_WEIGHT = 15;
const WEAK_ADDRESS_WEIGHT = 10;
const NAME_WEIGHT = 10;
const TRUSTED_WEIGHT = -30;
const OVERRIDE_WEIGHT = 100;

const WEIGHTS: Readonly<Record<RiskRuleKey, number>> = {
  watchlisted: WATCHLISTED_WEIGHT,
  repeated_refusals: REFUSALS_WEIGHT,
  burst_orders: BURST_WEIGHT,
  duplicate_order: DUPLICATE_WEIGHT,
  cancel_history: CANCELLATIONS_WEIGHT,
  high_value_new_customer: HIGH_VALUE_WEIGHT,
  landline_only: LANDLINE_WEIGHT,
  weak_address: WEAK_ADDRESS_WEIGHT,
  name_suspicious: NAME_WEIGHT,
  trusted_customer: TRUSTED_WEIGHT,
  manual_override: OVERRIDE_WEIGHT,
};

const MIN_REFUSALS = 2;
const BURST_WINDOW_MINUTES = 60;
const BURST_PHONE_ORDERS = 3;
const BURST_IP_ORDERS = 5;
const DUPLICATE_WINDOW_HOURS = 24;
const MIN_CANCELLED = 3;
const HIGH_VALUE_MIN_TOTAL = '20000.00';
const MIN_ADDRESS_LENGTH = 10;
const MIN_NAME_LETTERS = 3;
const MAX_REPEATED_CHARACTER = 3;
const TRUSTED_MIN_DELIVERED = 3;

export const DEFAULT_RISK_RULES: Readonly<Record<RiskRuleKey, RuleDefault>> = {
  watchlisted: { name: 'Phone on the watchlist', description: 'An active watchlist entry for this phone.', weight: WEIGHTS.watchlisted, params: {} },
  repeated_refusals: { name: 'Refused deliveries', description: 'The customer refused parcels before.', weight: WEIGHTS.repeated_refusals, params: { minRefusals: MIN_REFUSALS } },
  burst_orders: {
    name: 'Many orders in a short time',
    description: 'The same phone or connection placed several orders within the window.',
    weight: WEIGHTS.burst_orders,
    params: { windowMinutes: BURST_WINDOW_MINUTES, phoneOrders: BURST_PHONE_ORDERS, ipOrders: BURST_IP_ORDERS },
  },
  duplicate_order: { name: 'Possible duplicate', description: 'The same phone has an open order placed recently.', weight: WEIGHTS.duplicate_order, params: { windowHours: DUPLICATE_WINDOW_HOURS } },
  cancel_history: { name: 'Cancellations', description: 'The customer cancelled several orders before.', weight: WEIGHTS.cancel_history, params: { minCancelled: MIN_CANCELLED } },
  high_value_new_customer: { name: 'Large first order', description: 'No delivered order yet and a large total.', weight: WEIGHTS.high_value_new_customer, params: { minTotal: HIGH_VALUE_MIN_TOTAL } },
  landline_only: { name: 'Landline only', description: 'Only a landline number was given.', weight: WEIGHTS.landline_only, params: {} },
  weak_address: { name: 'Short address', description: 'Home delivery with a missing or very short address.', weight: WEIGHTS.weak_address, params: { minLength: MIN_ADDRESS_LENGTH } },
  name_suspicious: {
    name: 'Unusual name',
    description: 'The name is too short, has digits or repeats one character.',
    weight: WEIGHTS.name_suspicious,
    params: { minLetters: MIN_NAME_LETTERS, maxRepeat: MAX_REPEATED_CHARACTER },
  },
  trusted_customer: { name: 'Trusted customer', description: 'Several delivered orders and no refusal.', weight: WEIGHTS.trusted_customer, params: { minDelivered: TRUSTED_MIN_DELIVERED } },
  manual_override: { name: 'Staff decision', description: 'Staff marked this customer as trusted or blocked.', weight: WEIGHTS.manual_override, params: {} },
};

const NO_HIT = null;

const isRuleKey = (key: string): key is RiskRuleKey => (RISK_RULE_KEYS as readonly string[]).includes(key);

/** A parameter from the stored rule when usable, else the default. */
const paramsOf = (row: RiskRuleRow, key: RiskRuleKey): RuleParams => {
  const stored = row.params !== null && typeof row.params === 'object' && !Array.isArray(row.params) ? (row.params as Record<string, unknown>) : {};
  const usable = Object.entries(stored).filter((entry): entry is [string, number | string] => typeof entry[1] === 'number' || typeof entry[1] === 'string');
  return { ...DEFAULT_RISK_RULES[key].params, ...Object.fromEntries(usable) };
};

const num = (params: RuleParams, name: string): number => Number(params[name]);

// Letters in any script (Arabic, Latin…).
// Matches "ب" and "é"; rejects "7" and "-".
// https://regex101.com/?flavor=javascript&flags=gu&regex=%5Cp%7BL%7D&testString=%D8%A8%C3%A97-
const LETTER = /\p{L}/gu;
// A digit anywhere. Matches "Ali2"; rejects "Ali".
// https://regex101.com/?flavor=javascript&regex=%5Cd&testString=Ali2
const DIGIT = /\d/;
// An Algerian landline in E.164: +213 then 8 digits starting 2, 3 or 4. Matches "+21321234567"; rejects "+213555123456".
// https://regex101.com/?flavor=javascript&regex=%5E%5C%2B213%5B234%5D%5Cd%7B7%7D%24&testString=%2B21321234567%0A%2B213555123456
const LANDLINE = /^\+213[234]\d{7}$/;

/**
 * One character more than `maxRepeat` times in a row: "(.)\1{3,}" for 3.
 * Matches "aaaa" and "بببب"; rejects "aaa".
 * https://regex101.com/?flavor=javascript&flags=u&regex=(.)%5C1%7B3%2C%7D&testString=aaaa%0Aaaa
 */
const repeatsMoreThan = (text: string, maxRepeat: number): boolean => new RegExp(`(.)\\1{${maxRepeat},}`, 'u').test(text);

type Evaluator = (context: RiskContext, params: RuleParams) => RiskEvidence | null;

/** Each rule: evidence when it applies, null otherwise. Pure. */
const EVALUATORS: Readonly<Record<RiskRuleKey, Evaluator>> = {
  watchlisted: (context) => (context.watchlist ? { severity: context.watchlist.severity, reason: context.watchlist.reason } : NO_HIT),
  repeated_refusals: (context, params) => (context.profile && context.profile.refusedOrders >= num(params, 'minRefusals') ? { refusedOrders: context.profile.refusedOrders } : NO_HIT),
  burst_orders: (context, params) => {
    const byPhone = context.recentOrdersByPhone >= num(params, 'phoneOrders');
    const byIp = context.recentOrdersByIp !== null && context.recentOrdersByIp >= num(params, 'ipOrders');
    return byPhone || byIp ? { ordersByPhone: context.recentOrdersByPhone, ordersByIp: context.recentOrdersByIp, windowMinutes: num(params, 'windowMinutes') } : NO_HIT;
  },
  duplicate_order: (context) => (context.duplicateOf ? { orderNumber: context.duplicateOf.orderNumber } : NO_HIT),
  cancel_history: (context, params) => (context.profile && context.profile.cancelledOrders >= num(params, 'minCancelled') ? { cancelledOrders: context.profile.cancelledOrders } : NO_HIT),
  high_value_new_customer: (context, params) =>
    (context.profile?.deliveredOrders ?? 0) === 0 && new Prisma.Decimal(context.total).greaterThanOrEqualTo(String(params.minTotal)) ? { total: context.total, minTotal: String(params.minTotal) } : NO_HIT,
  landline_only: (context) => (LANDLINE.test(context.phoneE164) && (context.phoneAlt === null || LANDLINE.test(context.phoneAlt)) ? { phone: 'landline' } : NO_HIT),
  weak_address: (context, params) => {
    const length = context.addressLine?.trim().length ?? 0;
    return context.deliveryMode === 'home' && length < num(params, 'minLength') ? { addressLength: length } : NO_HIT;
  },
  name_suspicious: (context, params) => {
    const letters = context.fullName.match(LETTER)?.length ?? 0;
    const hasDigits = DIGIT.test(context.fullName);
    const repeated = repeatsMoreThan(context.fullName.toLowerCase(), num(params, 'maxRepeat'));
    return letters < num(params, 'minLetters') || hasDigits || repeated ? { letters, hasDigits, repeated } : NO_HIT;
  },
  trusted_customer: (context, params) =>
    context.profile && context.profile.deliveredOrders >= num(params, 'minDelivered') && context.profile.refusedOrders === 0 ? { deliveredOrders: context.profile.deliveredOrders } : NO_HIT,
  manual_override: (context) => (context.profile?.manualOverride === 'trusted' || context.profile?.manualOverride === 'blocked' ? { override: context.profile.manualOverride } : NO_HIT),
};

export const levelOf = (score: number): RiskLevel => {
  if (score >= RISK_LEVEL_THRESHOLDS.high) return 'high';
  return score >= RISK_LEVEL_THRESHOLDS.medium ? 'medium' : 'low';
};

/** Stable JSON: object keys sorted, so equal rule sets hash the same. */
const canonical = (value: unknown): string =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? `{${Object.keys(value)
        .toSorted()
        .map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`)
        .join(',')}}`
    : JSON.stringify(value);

const VERSION_LENGTH = 12;

/** Identifies the rules an assessment used: changes whenever a weight, parameter, version or activation changes. */
export const rulesetVersion = (rules: readonly RiskRuleRow[]): string =>
  createHash('sha256')
    .update(canonical(rules.map((rule) => ({ key: rule.key, weight: rule.weight, params: rule.params, isActive: rule.isActive, version: rule.version })).toSorted((a, b) => a.key.localeCompare(b.key))))
    .digest('hex')
    .slice(0, VERSION_LENGTH);

/** The parameters the context loader needs (time windows), from the active rules. */
export const windowsOf = (rules: readonly RiskRuleRow[]): { burstMinutes: number | null; duplicateHours: number | null } => {
  const active = (key: RiskRuleKey) => rules.find((rule) => rule.key === key && rule.isActive);
  const burst = active('burst_orders');
  const duplicate = active('duplicate_order');
  return { burstMinutes: burst ? num(paramsOf(burst, 'burst_orders'), 'windowMinutes') : null, duplicateHours: duplicate ? num(paramsOf(duplicate, 'duplicate_order'), 'windowHours') : null };
};

const holdOf = (context: RiskContext, level: RiskLevel, trusted: boolean, reasons: readonly RiskReason[]): RiskHoldReason | null => {
  const watchlistBlock = reasons.some((reason) => reason.key === 'watchlisted') && context.watchlist?.severity === 'block_cod';
  if (watchlistBlock || context.profile?.manualOverride === 'blocked') return 'block_cod';
  return level === 'high' && !trusted ? 'high_risk' : null;
};

/**
 * Scores an order (spec §12): the sum of the triggered rules' weights,
 * floored at 0. A staff "trusted" override sets the score to 0 (the
 * reasons stay visible); "blocked" holds cash on delivery. A watchlist entry
 * with severity block_cod holds too, whatever the score. Never rejects.
 */
export const assess = (context: RiskContext, rules: readonly RiskRuleRow[]): RiskResult => {
  const reasons = rules
    .filter((rule) => rule.isActive && isRuleKey(rule.key))
    .flatMap((rule): RiskReason[] => {
      const key = rule.key as RiskRuleKey;
      const evidence = EVALUATORS[key](context, paramsOf(rule, key));
      if (!evidence) return [];
      const weight = key === 'manual_override' && context.profile?.manualOverride === 'trusted' ? 0 : rule.weight;
      return [{ key, weight, version: rule.version, evidence, messageKey: `risk.${key}` }];
    });
  const trusted = reasons.some((reason) => reason.key === 'manual_override') && context.profile?.manualOverride === 'trusted';
  const sum = reasons.reduce((total, reason) => total + reason.weight, 0);
  const score = trusted ? 0 : Math.max(0, sum);
  const level = levelOf(score);
  return { score, level, reasons, rulesetVersion: rulesetVersion(rules), hold: holdOf(context, level, trusted, reasons), duplicateOfOrderId: context.duplicateOf?.orderId ?? null };
};
