/**
 * Fraud review vocabulary (spec §12). Scores are explainable: every point
 * comes from a named rule with its evidence. Nothing is rejected
 * automatically; high risk only holds the order for staff review.
 */

export const RISK_RULE_KEYS = [
  'watchlisted',
  'repeated_refusals',
  'burst_orders',
  'duplicate_order',
  'cancel_history',
  'high_value_new_customer',
  'landline_only',
  'weak_address',
  'name_suspicious',
  'trusted_customer',
  'manual_override',
] as const;
export type RiskRuleKey = (typeof RISK_RULE_KEYS)[number];

export const RISK_LEVELS = ['low', 'medium', 'high'] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];

const MEDIUM_FROM_SCORE = 30;
const HIGH_FROM_SCORE = 60;

/** Score boundaries: low < 30 ≤ medium < 60 ≤ high. */
export const RISK_LEVEL_THRESHOLDS = { medium: MEDIUM_FROM_SCORE, high: HIGH_FROM_SCORE } as const;

/** Why an order is held for staff (orders.hold_reason). */
export const RISK_HOLD_REASONS = ['high_risk', 'block_cod'] as const;
export type RiskHoldReason = (typeof RISK_HOLD_REASONS)[number];

export type RiskEvidence = Record<string, string | number | boolean | null>;

/** One triggered rule, as stored in risk_assessments.triggered_rules. */
export type RiskReason = {
  key: RiskRuleKey;
  weight: number;
  /** The rule's version when it was applied. */
  version: number;
  evidence: RiskEvidence;
  /** Translation key of the staff-facing explanation. */
  messageKey: `risk.${RiskRuleKey}`;
};

/**
 * Risk administration (spec §12, task D4): rules, watchlist and staff
 * overrides. Reading needs customers.read; changes customers.manage_risk.
 */
export const WATCHLIST_SEVERITIES = ['watch', 'block_cod'] as const;
export type WatchlistSeverity = (typeof WATCHLIST_SEVERITIES)[number];

/** A watchlist entry never lasts longer than this; it can be added again. */
export const WATCHLIST_MAX_DAYS = 180;

export const RISK_OVERRIDES = ['trusted', 'blocked'] as const;
export type RiskOverride = (typeof RISK_OVERRIDES)[number];

/** Rule weights stay within ± this many points. */
export const RISK_RULE_MAX_WEIGHT = 100;

export type RiskRuleView = {
  key: RiskRuleKey;
  name: string;
  description: string | null;
  weight: number;
  /** Numeric thresholds; keys are fixed by the rule (defaults show what each one is). */
  params: Record<string, number>;
  defaultParams: Record<string, number>;
  defaultWeight: number;
  isActive: boolean;
  version: number;
  updatedAt: string;
};

export type UpdateRiskRuleRequest = { weight?: number; isActive?: boolean; params?: Record<string, number> };

export type WatchlistEntryView = {
  id: string;
  phone: string;
  reason: string;
  severity: WatchlistSeverity;
  source: string;
  addedByName: string | null;
  createdAt: string;
  expiresAt: string;
  liftedAt: string | null;
  liftReason: string | null;
  /** Not lifted and not expired. */
  active: boolean;
};

export type AddWatchlistRequest = { phone: string; reason: string; severity: WatchlistSeverity; /** 1 to WATCHLIST_MAX_DAYS. */ days: number };

export type LiftWatchlistRequest = { reason: string };

export type RiskOverrideView = { customerId: string; phone: string; fullName: string; override: RiskOverride; reason: string | null; deliveredOrders: number; refusedOrders: number };

/** `override: null` removes the mark (a reason is still required, for the audit log). */
export type SetRiskOverrideRequest = { phone: string; override: RiskOverride | null; reason: string };
