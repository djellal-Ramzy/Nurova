import type { PublicSale } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { bestCampaign, type CampaignRule } from '../discounts/discount-rules.js';

type Decimal = Prisma.Decimal;

const PRICE_DECIMALS = 2;
const HUNDRED = 100;

/** The variant a product is shown at: its cheapest, with that variant's compare-at price. */
export type SaleBase = { productId: string; categoryPaths: readonly string[]; price: Decimal; compareAt: Decimal | null };

/**
 * The sale shown on a card or product page, or null. The struck price is the
 * higher of the variant price and its compare-at price; a live campaign
 * lowers the price from the variant price. No campaign and no compare-at
 * above the price means no sale.
 */
export const saleOf = (campaigns: readonly CampaignRule[], base: SaleBase): PublicSale | null => {
  const listPrice = base.compareAt && base.compareAt.gt(base.price) ? base.compareAt : base.price;
  const offer = bestCampaign(campaigns, base.productId, base.categoryPaths, base.price);
  const price = offer?.price ?? base.price;
  if (price.gte(listPrice)) return null;
  return {
    price: price.toFixed(PRICE_DECIMALS),
    listPrice: listPrice.toFixed(PRICE_DECIMALS),
    percent: listPrice.sub(price).mul(HUNDRED).div(listPrice).toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP).toNumber(),
    endsAt: offer?.rule.endsAt.toISOString() ?? null,
    showCountdown: offer?.rule.showCountdown ?? false,
    campaignSlug: offer?.rule.slug ?? null,
  };
};

/** Products a campaign covers, as a condition on the product row "p". */
export const coveredBy = (rule: CampaignRule): Prisma.Sql => {
  if (rule.target === 'store') return Prisma.sql`TRUE`;
  if (rule.target === 'products') return Prisma.sql`p.id = ANY(${[...rule.productIds]}::uuid[])`;
  // A category path holds its ancestors' ids and its own: "/root/child".
  return Prisma.sql`EXISTS (
    SELECT 1 FROM product_categories cpc JOIN categories cc ON cc.id = cpc.category_id
     WHERE cpc.product_id = p.id AND string_to_array(cc.path, '/') && ${[...rule.categoryIds]}::text[])`;
};

const MARKED_DOWN = Prisma.sql`EXISTS (
  SELECT 1 FROM product_variants sv
   WHERE sv.product_id = p.id AND sv.deleted_at IS NULL AND sv.is_active AND sv.compare_at_price > sv.price)`;

/** On sale: covered by a live campaign, or with a variant whose compare-at price is above its price. */
export const onSaleCondition = (campaigns: readonly CampaignRule[]): Prisma.Sql =>
  Prisma.sql`(${Prisma.join([MARKED_DOWN, ...campaigns.map(coveredBy)], ' OR ')})`;
