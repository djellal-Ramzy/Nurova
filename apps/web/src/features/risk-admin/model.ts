import { RISK_RULE_MAX_WEIGHT, WATCHLIST_MAX_DAYS, type AddWatchlistRequest, type RiskOverride, type RiskRuleView, type UpdateRiskRuleRequest, type WatchlistSeverity } from '@nuvora/contracts';

const REASON_MIN_LENGTH = 3;
/** An Algerian number has 9 digits after the trunk 0 or the 213 code. */
const NATIONAL_DIGITS = 9;
export const DEFAULT_WATCHLIST_DAYS = 30;

// Characters that are not digits. Matches " ", "-", "+"; leaves "0555123456" untouched.
// https://regex101.com/?flavor=javascript&flags=g&regex=%5CD&testString=%2B213%20555-12-34-56
const NON_DIGITS = /\D/g;
// A whole number written with digits only. Matches "30", "0"; rejects "3.5", "-1", "".
// https://regex101.com/?flavor=javascript&regex=%5E%5Cd%2B%24&testString=30%0A3.5%0A-1
const WHOLE = /^\d+$/;
// A signed whole number. Matches "-30", "45"; rejects "4.5", "--1", "".
// https://regex101.com/?flavor=javascript&regex=%5E-%3F%5Cd%2B%24&testString=-30%0A45%0A4.5
const SIGNED_WHOLE = /^-?\d+$/;
// A non-negative decimal. Matches "20000", "2.5"; rejects "-1", "1e3", "".
// https://regex101.com/?flavor=javascript&regex=%5E%5Cd%2B(%5C.%5Cd%2B)%3F%24&testString=20000%0A2.5%0A-1
const DECIMAL = /^\d+(\.\d+)?$/;

/** Enough of a phone number to send (the API normalises and checks it): 9 national digits. */
export const looksLikePhone = (raw: string): boolean => {
  const digits = raw.replace(NON_DIGITS, '');
  return digits.length >= NATIONAL_DIGITS && digits.length <= NATIONAL_DIGITS + '213'.length;
};

export const reasonOk = (raw: string): boolean => raw.trim().length >= REASON_MIN_LENGTH;

export type WatchlistDraft = { phone: string; reason: string; severity: WatchlistSeverity; days: string };

export const EMPTY_WATCHLIST: WatchlistDraft = { phone: '', reason: '', severity: 'watch', days: String(DEFAULT_WATCHLIST_DAYS) };

export type WatchlistProblem = 'phone' | 'reason' | 'days';

/** Every problem of the form, so all of them show at once. */
export const watchlistProblems = (draft: WatchlistDraft): WatchlistProblem[] => {
  const days = Number(draft.days);
  return [
    ...(looksLikePhone(draft.phone) ? [] : ['phone' as const]),
    ...(reasonOk(draft.reason) ? [] : ['reason' as const]),
    ...(WHOLE.test(draft.days) && days >= 1 && days <= WATCHLIST_MAX_DAYS ? [] : ['days' as const]),
  ];
};

export const watchlistRequestOf = (draft: WatchlistDraft): AddWatchlistRequest => ({ phone: draft.phone.trim(), reason: draft.reason.trim(), severity: draft.severity, days: Number(draft.days) });

export type OverrideChoice = RiskOverride | 'none';

export type RuleDraft = { weight: string; isActive: boolean; params: Record<string, string> };

export const ruleDraftOf = (rule: RiskRuleView): RuleDraft => ({
  weight: String(rule.weight),
  isActive: rule.isActive,
  params: Object.fromEntries(Object.entries(rule.params).map(([key, value]) => [key, String(value)])),
});

export type RuleProblems = { weight: boolean; params: string[] };

export const ruleProblems = (draft: RuleDraft): RuleProblems => ({
  weight: !SIGNED_WHOLE.test(draft.weight.trim()) || Math.abs(Number(draft.weight)) > RISK_RULE_MAX_WEIGHT,
  params: Object.entries(draft.params)
    .filter(([, value]) => !DECIMAL.test(value.trim()))
    .map(([key]) => key),
});

/** Only what changed; null when nothing did. */
export const ruleRequestOf = (rule: RiskRuleView, draft: RuleDraft): UpdateRiskRuleRequest | null => {
  const weight = Number(draft.weight);
  const params = Object.fromEntries(
    Object.entries(draft.params)
      .map(([key, value]) => [key, Number(value)] as const)
      .filter(([key, value]) => rule.params[key] !== value),
  );
  const request: UpdateRiskRuleRequest = {
    ...(weight === rule.weight ? {} : { weight }),
    ...(draft.isActive === rule.isActive ? {} : { isActive: draft.isActive }),
    ...(Object.keys(params).length > 0 ? { params } : {}),
  };
  return Object.keys(request).length > 0 ? request : null;
};
