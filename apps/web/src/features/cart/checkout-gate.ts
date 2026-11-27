import type { CartView } from '@nuvora/contracts';

/** Checkout opens only for a non-empty cart whose every line can be bought as it is. */
export const canCheckout = (cart: CartView): boolean => cart.lines.length > 0 && !cart.hasIssues && cart.lines.every((line) => line.issue === null);
