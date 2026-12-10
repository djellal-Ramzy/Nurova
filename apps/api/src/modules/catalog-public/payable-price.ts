import { Prisma } from '@nuvora/database';
import type { CampaignRule } from '../discounts/discount-rules.js';
import { coveredBy } from './sale-of.js';

const PERCENT_BASE = 100;

/** What a campaign takes off `base`, rounded to the whole dinar half up (as `campaignUnitPrice`). */
const offSql = (rule: CampaignRule, base: Prisma.Sql): Prisma.Sql => {
  const value = Prisma.sql`${rule.value.toString()}::numeric`;
  return rule.valueType === 'percentage' ? Prisma.sql`round(${base} * ${value} / ${PERCENT_BASE})` : Prisma.sql`round(${value})`;
};

/** The campaign price of `base` when the rule covers the product row "p", else NULL. */
const campaignPriceSql = (rule: CampaignRule, base: Prisma.Sql): Prisma.Sql =>
  Prisma.sql`CASE WHEN ${coveredBy(rule)} THEN GREATEST(${base} - ${offSql(rule, base)}, 0) END`;

/**
 * The price the customer pays for `base` on the product row "p": the lowest
 * of `base` and every covering campaign's price (LEAST ignores NULLs), as
 * `bestCampaign` picks it in `saleOf`.
 */
export const payablePriceSql = (campaigns: readonly CampaignRule[], base: Prisma.Sql): Prisma.Sql =>
  Prisma.sql`LEAST(${Prisma.join([base, ...campaigns.map((rule) => campaignPriceSql(rule, base))], ', ')})`;
