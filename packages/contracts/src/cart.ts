import type { ContentLocaleKey } from './catalog-admin.js';
import type { PublicMedia } from './catalog-public.js';
import type { LineCampaign } from './discounts.js';

/** Most units of one variant in a cart. */
export const MAX_CART_LINE_QUANTITY = 20;

/** Why a line cannot be bought as it is (checked on every read). */
export type CartLineIssue = 'unavailable' | 'quantity_reduced';

export type CartLine = {
  id: string;
  variantId: string;
  productSlug: string;
  title: string;
  contentLocale: ContentLocaleKey;
  variantTitle: string;
  /** Empty when the product has no option (its single variant). */
  options: { name: string; value: string }[];
  image: PublicMedia | null;
  /** Live price: never a snapshot. Null when the line is unavailable. */
  unitPrice: string | null;
  compareAtPrice: string | null;
  /** What can be bought now: the stored quantity, reduced to what is available. */
  quantity: number;
  lineTotal: string;
  issue: CartLineIssue | null;
  /** The seasonal campaign behind unitPrice, if any. */
  campaign: LineCampaign | null;
};

export type CartView = {
  lines: CartLine[];
  /** Units over the lines without an issue that blocks buying. */
  itemCount: number;
  subtotal: string;
  currency: 'DZD';
  hasIssues: boolean;
};
