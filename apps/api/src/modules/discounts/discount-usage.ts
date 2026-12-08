import type { Prisma } from '@nuvora/database';
import { basketAmount, type BasketAmountRule } from './discount-rules.js';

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

/**
 * Gives an order's uses back (cancellation, or a discount removed by a staff
 * edit): its `applied` redemptions become `reversed` and each one returns a
 * use to its discount and code. Only redemptions this call reverses count,
 * so running it twice gives nothing back twice; counters never go below 0.
 */
export const releaseUses = async (tx: Tx, orderId: string): Promise<void> => {
  const reversed = await tx.$queryRaw<{ discount_id: string; coupon_id: string | null }[]>`
    UPDATE coupon_redemptions SET status = 'reversed' WHERE order_id = ${orderId}::uuid AND status = 'applied' RETURNING discount_id, coupon_id`;
  await reversed.reduce<Promise<void>>(async (previous, row) => {
    await previous;
    await tx.$executeRaw`UPDATE discounts SET usage_count = GREATEST(usage_count - 1, 0), updated_at = now() WHERE id = ${row.discount_id}::uuid`;
    if (row.coupon_id !== null) await tx.$executeRaw`UPDATE coupons SET usage_count = GREATEST(usage_count - 1, 0) WHERE id = ${row.coupon_id}::uuid`;
  }, Promise.resolve());
};

/** The rule as the order recorded it (OrderDiscount columns). */
export type OrderDiscountSnapshot = BasketAmountRule & { minSubtotal: Prisma.Decimal | null };

/**
 * A basket discount after a staff edit, from the order's own snapshot, never
 * the live discount; dates and limits are not checked again (spec §6.7).
 * 'removed' when the new subtotal is under the recorded minimum.
 */
export const recomputeDiscount = (snapshot: OrderDiscountSnapshot, subtotal: Prisma.Decimal, shippingFee: Prisma.Decimal): Prisma.Decimal | 'removed' => {
  if (snapshot.minSubtotal !== null && subtotal.lessThan(snapshot.minSubtotal)) return 'removed';
  return basketAmount(snapshot, subtotal, shippingFee);
};
