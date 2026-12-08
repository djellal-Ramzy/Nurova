import type { Prisma } from '@nuvora/database';

type Tx = Prisma.TransactionClient;

/**
 * Takes one use of a discount (and of its code) inside the order
 * transaction. The update only matches while the counter is under its
 * limit, so two orders racing for the last use cannot both get it: the
 * second waits on the row lock, then matches nothing (spec §6.5).
 * False means the limit was reached; the caller refuses the order.
 */
export const consumeUse = async (tx: Tx, discountId: string, couponId: string | null): Promise<boolean> => {
  const discounts = await tx.$executeRaw`UPDATE discounts SET usage_count = usage_count + 1, updated_at = now() WHERE id = ${discountId}::uuid AND (usage_limit IS NULL OR usage_count < usage_limit)`;
  if (discounts === 0) return false;
  if (couponId === null) return true;
  const coupons = await tx.$executeRaw`UPDATE coupons SET usage_count = usage_count + 1 WHERE id = ${couponId}::uuid AND (usage_limit IS NULL OR usage_count < usage_limit)`;
  return coupons > 0;
};
