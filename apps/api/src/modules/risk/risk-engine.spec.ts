import { RISK_RULE_KEYS, type RiskRuleKey } from '@nuvora/contracts';
import { assess, DEFAULT_RISK_RULES, levelOf, rulesetVersion, windowsOf, type RiskContext, type RiskRuleRow } from './risk-engine.js';

const LOW_TOP = 29;
const MEDIUM_FROM = 30;
const MEDIUM_TOP = 59;
const HIGH_FROM = 60;
const BURST_MINUTES = 60;
const DUPLICATE_HOURS = 24;
const EDITED_WEIGHT = 45;
const TWO = 2;
const THREE = 3;
const FOUR = 4;
const FIVE = 5;
const RETIRED_WEIGHT = 99;
const SHORTER_WINDOW_MINUTES = 30;

const defaults = (): RiskRuleRow[] => RISK_RULE_KEYS.map((key) => ({ key, weight: DEFAULT_RISK_RULES[key].weight, params: DEFAULT_RISK_RULES[key].params, isActive: true, version: 1 }));

/** A clean order: nothing triggers. */
const context = (overrides: Partial<RiskContext> = {}): RiskContext => ({
  phoneE164: '+213555123456',
  phoneAlt: null,
  fullName: 'Amina Benali',
  addressLine: 'Cité 200 logements, bloc B',
  deliveryMode: 'home',
  total: '4300.00',
  profile: { deliveredOrders: 1, refusedOrders: 0, cancelledOrders: 0, manualOverride: null },
  watchlist: null,
  recentOrdersByPhone: 0,
  recentOrdersByIp: 0,
  duplicateOf: null,
  ...overrides,
});

const profile = (overrides: Partial<NonNullable<RiskContext['profile']>>): RiskContext['profile'] => ({ deliveredOrders: 1, refusedOrders: 0, cancelledOrders: 0, manualOverride: null, ...overrides });

const keysOf = (ctx: RiskContext, rules = defaults()): RiskRuleKey[] => assess(ctx, rules).reasons.map((reason) => reason.key);

describe('risk engine', () => {
  it('a clean order scores 0, low, no hold', () => {
    expect(assess(context(), defaults())).toMatchObject({ score: 0, level: 'low', reasons: [], hold: null, duplicateOfOrderId: null });
  });

  it('levels at their boundaries: 29 low, 30 medium, 59 medium, 60 high', () => {
    expect([LOW_TOP, MEDIUM_FROM, MEDIUM_TOP, HIGH_FROM].map(levelOf)).toEqual(['low', 'medium', 'medium', 'high']);
  });

  it('watchlisted: an active entry; block_cod holds whatever the score', () => {
    expect(keysOf(context({ watchlist: { severity: 'watch', reason: 'fake orders' } }))).toEqual(['watchlisted']);
    const blocked = assess(context({ watchlist: { severity: 'block_cod', reason: 'refused 4 parcels' } }), defaults());
    expect(blocked).toMatchObject({ score: DEFAULT_RISK_RULES.watchlisted.weight, level: 'high', hold: 'block_cod' });
  });

  it('repeated_refusals from 2', () => {
    expect(keysOf(context({ profile: profile({ refusedOrders: 1 }) }))).toEqual([]);
    expect(keysOf(context({ profile: profile({ refusedOrders: TWO }) }))).toEqual(['repeated_refusals']);
  });

  it('burst_orders: 3 earlier orders by phone or 5 by IP hash in the window; unknown IP never counts', () => {
    expect(keysOf(context({ recentOrdersByPhone: TWO, recentOrdersByIp: FOUR }))).toEqual([]);
    expect(keysOf(context({ recentOrdersByPhone: THREE }))).toEqual(['burst_orders']);
    expect(keysOf(context({ recentOrdersByIp: FIVE }))).toEqual(['burst_orders']);
    expect(keysOf(context({ recentOrdersByIp: null }))).toEqual([]);
  });

  it('duplicate_order points at the earlier order', () => {
    const result = assess(context({ duplicateOf: { orderId: 'o-1', orderNumber: 'NV-000123' } }), defaults());
    expect(result).toMatchObject({ duplicateOfOrderId: 'o-1', reasons: [{ key: 'duplicate_order', evidence: { orderNumber: 'NV-000123' } }] });
  });

  it('cancel_history from 3', () => {
    expect(keysOf(context({ profile: profile({ cancelledOrders: TWO }) }))).toEqual([]);
    expect(keysOf(context({ profile: profile({ cancelledOrders: THREE }) }))).toEqual(['cancel_history']);
  });

  it('high_value_new_customer from 20000.00 without a delivered order', () => {
    const fresh = profile({ deliveredOrders: 0 });
    expect(keysOf(context({ total: '19999.99', profile: fresh }))).toEqual([]);
    expect(keysOf(context({ total: '20000.00', profile: fresh }))).toEqual(['high_value_new_customer']);
    expect(keysOf(context({ total: '20000.00', profile: null }))).toEqual(['high_value_new_customer']);
    expect(keysOf(context({ total: '20000.00' }))).toEqual([]);
  });

  it('landline_only unless a mobile is given too', () => {
    expect(keysOf(context({ phoneE164: '+21321234567' }))).toEqual(['landline_only']);
    expect(keysOf(context({ phoneE164: '+21321234567', phoneAlt: '+213661234567' }))).toEqual([]);
  });

  it('weak_address under 10 characters, home delivery only', () => {
    expect(keysOf(context({ addressLine: '123456789' }))).toEqual(['weak_address']);
    expect(keysOf(context({ addressLine: '1234567890' }))).toEqual([]);
    expect(keysOf(context({ addressLine: null, deliveryMode: 'stop_desk' }))).toEqual([]);
  });

  it('name_suspicious: under 3 letters, digits, or one character more than 3 times in a row', () => {
    expect(keysOf(context({ fullName: 'علي' }))).toEqual([]);
    expect(keysOf(context({ fullName: 'Al' }))).toEqual(['name_suspicious']);
    expect(keysOf(context({ fullName: 'Amina 2' }))).toEqual(['name_suspicious']);
    expect(keysOf(context({ fullName: 'Aaaa' }))).toEqual(['name_suspicious']);
    expect(keysOf(context({ fullName: 'Aaa Benali' }))).toEqual([]);
  });

  it('trusted_customer from 3 delivered and no refusal lowers the score, never below 0', () => {
    expect(keysOf(context({ profile: profile({ deliveredOrders: TWO }) }))).toEqual([]);
    const trusted = assess(context({ profile: profile({ deliveredOrders: THREE }), addressLine: 'short' }), defaults());
    expect(trusted).toMatchObject({ score: 0, reasons: [{ key: 'weak_address' }, { key: 'trusted_customer', weight: DEFAULT_RISK_RULES.trusted_customer.weight }] });
    expect(keysOf(context({ profile: profile({ deliveredOrders: THREE, refusedOrders: TWO }) }))).toEqual(['repeated_refusals']);
  });

  it('overrides: trusted scores 0 with reasons kept; blocked holds cash on delivery', () => {
    const risky = { recentOrdersByPhone: THREE, watchlist: { severity: 'watch', reason: 'pattern' } };
    const trusted = assess(context({ ...risky, profile: profile({ manualOverride: 'trusted' }) }), defaults());
    expect(trusted).toMatchObject({ score: 0, level: 'low', hold: null });
    expect(trusted.reasons.map((reason) => reason.key)).toEqual(['watchlisted', 'burst_orders', 'manual_override']);

    const blocked = assess(context({ profile: profile({ manualOverride: 'blocked' }) }), defaults());
    expect(blocked).toMatchObject({ score: DEFAULT_RISK_RULES.manual_override.weight, level: 'high', hold: 'block_cod' });
  });

  it('high risk holds for review; nothing is rejected', () => {
    const result = assess(context({ recentOrdersByPhone: THREE, profile: profile({ refusedOrders: TWO }) }), defaults());
    expect(result).toMatchObject({ level: 'high', hold: 'high_risk' });
  });

  it('uses edited weights and parameters, ignores inactive and unknown rules, falls back on bad parameters', () => {
    const rules = defaults().map((rule) => {
      if (rule.key === 'repeated_refusals') return { ...rule, weight: EDITED_WEIGHT, params: { minRefusals: 1 } };
      if (rule.key === 'cancel_history') return { ...rule, isActive: false };
      return rule.key === 'weak_address' ? { ...rule, params: { minLength: { bad: true } } } : rule;
    });
    const result = assess(context({ profile: profile({ refusedOrders: 1, cancelledOrders: FIVE }), addressLine: 'short' }), [...rules, { key: 'retired_rule', weight: RETIRED_WEIGHT, params: {}, isActive: true, version: 1 }]);
    expect(result.reasons.map((reason) => [reason.key, reason.weight])).toEqual([
      ['repeated_refusals', EDITED_WEIGHT],
      ['weak_address', DEFAULT_RISK_RULES.weak_address.weight],
    ]);
  });

  it('ruleset version changes when a weight, parameter, activation or version changes, not with order', () => {
    const base = rulesetVersion(defaults());
    expect(rulesetVersion(defaults().toReversed())).toBe(base);
    const edited = (change: Partial<RiskRuleRow>) => rulesetVersion(defaults().map((rule) => (rule.key === 'burst_orders' ? { ...rule, ...change } : rule)));
    expect(new Set([base, edited({ weight: EDITED_WEIGHT }), edited({ params: { windowMinutes: SHORTER_WINDOW_MINUTES } }), edited({ isActive: false }), edited({ version: TWO })]).size).toBe(FIVE);
    expect(assess(context(), defaults()).rulesetVersion).toBe(base);
  });

  it('tells the loader which windows to query', () => {
    expect(windowsOf(defaults())).toEqual({ burstMinutes: BURST_MINUTES, duplicateHours: DUPLICATE_HOURS });
    expect(windowsOf(defaults().map((rule) => ({ ...rule, isActive: false })))).toEqual({ burstMinutes: null, duplicateHours: null });
  });
});
