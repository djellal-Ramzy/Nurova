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
