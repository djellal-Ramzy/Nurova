import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { MAX_CART_LINE_QUANTITY } from '@nuvora/contracts';
import type { Prisma } from '@nuvora/database';
import type { AuthenticatedCustomer } from '../../common/auth/authenticated-customer.js';
import { PrismaService } from '../../database/prisma.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { CartCookies } from './cart-cookies.js';
import { isSellable } from './cart-view.service.js';

type Tx = Prisma.TransactionClient;

/** Who is shopping: a signed-in customer (their account cart) or a browser (its cookie cart). */
export type CartOwner = { customer: AuthenticatedCustomer | null; token: string | undefined };

const ACTIVE = 'active';
const TRANSACTION_TIMEOUT_MS = 10_000;

const notForSale = (): ConflictException => new ConflictException({ message: 'This item is not for sale', code: 'not_for_sale' });

/**
 * Cart changes. Every write re-checks the variant (live, active, product
 * published) and the quantity (at most 20 per line, at most what is
 * available unless the variant is untracked or on backorder). Prices are
 * never stored: the view reads them live. A guest cart lives behind its
 * cookie token; a signed-in customer's cart belongs to their account.
 */
@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly cookies: CartCookies,
  ) {}

  /** The owner's active cart, without creating one. */
  async find(owner: CartOwner): Promise<string | null> {
    if (owner.customer) {
      const cart = await this.prisma.cart.findFirst({
        where: { customerAccountId: owner.customer.id, status: ACTIVE },
        orderBy: { lastActivityAt: 'desc' },
        select: { id: true },
      });
      return cart?.id ?? null;
    }
    return owner.token ? this.guestCartId(this.prisma, owner.token) : null;
  }

  /** Adds units of a variant (to its line if there is one); returns the cart id and a new cookie token, if one was made. */
  async add(owner: CartOwner, variantId: string, quantity: number): Promise<{ cartId: string; newToken: string | null }> {
    return this.prisma.$transaction(
      async (tx) => {
        const { cartId, newToken } = await this.findOrCreate(tx, owner);
        const line = await tx.cartItem.findUnique({ where: { cartId_variantId: { cartId, variantId } }, select: { quantity: true } });
        const total = (line?.quantity ?? 0) + quantity;
        if (total > MAX_CART_LINE_QUANTITY) {
          throw new ConflictException({ message: `At most ${MAX_CART_LINE_QUANTITY} of one item`, code: 'line_limit' });
        }
        const productId = await this.checkPurchase(tx, variantId, total);
        await tx.cartItem.upsert({
          where: { cartId_variantId: { cartId, variantId } },
          update: { quantity: total },
          create: { cartId, variantId, productId, quantity: total },
        });
        await this.touch(tx, cartId);
        return { cartId, newToken };
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
  }

  async setQuantity(owner: CartOwner, lineId: string, quantity: number): Promise<string> {
    return this.prisma.$transaction(
      async (tx) => {
        const { cartId, variantId } = await this.requireLine(tx, owner, lineId);
        await this.checkPurchase(tx, variantId, quantity);
        await tx.cartItem.update({ where: { id: lineId }, data: { quantity } });
        await this.touch(tx, cartId);
        return cartId;
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
  }

  async remove(owner: CartOwner, lineId: string): Promise<string> {
    return this.prisma.$transaction(
      async (tx) => {
        const { cartId } = await this.requireLine(tx, owner, lineId);
        await tx.cartItem.delete({ where: { id: lineId } });
        await this.touch(tx, cartId);
        return cartId;
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
  }

  /**
   * Merges the browser's guest cart into the customer's account cart:
   * quantities add up, capped at 20 per line and by what is available. With
   * no account cart yet, the guest cart simply becomes it. Returns the
   * account cart id (null when neither exists).
   */
  async claim(customer: AuthenticatedCustomer, token: string | undefined): Promise<string | null> {
    return this.prisma.$transaction(
      async (tx) => {
        const accountCart = await tx.cart.findFirst({
          where: { customerAccountId: customer.id, status: ACTIVE },
          orderBy: { lastActivityAt: 'desc' },
          select: { id: true },
        });
        const guestId = token ? await this.guestCartId(tx, token) : null;
        if (!guestId) return accountCart?.id ?? null;
        if (!accountCart) {
          await tx.cart.update({ where: { id: guestId }, data: { customerAccountId: customer.id, lastActivityAt: new Date() } });
          return guestId;
        }
        const [guestLines, accountLines] = await Promise.all([
          tx.cartItem.findMany({ where: { cartId: guestId } }),
          tx.cartItem.findMany({ where: { cartId: accountCart.id }, select: { variantId: true, quantity: true } }),
        ]);
        const existing = new Map(accountLines.map((line) => [line.variantId, line.quantity]));
        const caps = await this.caps(tx, guestLines.map((line) => line.variantId));
        await Promise.all(
          guestLines.map((line) => {
            const quantity = Math.min(MAX_CART_LINE_QUANTITY, (existing.get(line.variantId) ?? 0) + line.quantity, caps.get(line.variantId) ?? MAX_CART_LINE_QUANTITY);
            return tx.cartItem.upsert({
              where: { cartId_variantId: { cartId: accountCart.id, variantId: line.variantId } },
              update: { quantity: Math.max(quantity, 1) },
              create: { cartId: accountCart.id, variantId: line.variantId, productId: line.productId, quantity: Math.max(quantity, 1) },
            });
          }),
        );
        await tx.cart.delete({ where: { id: guestId } });
        await this.touch(tx, accountCart.id);
        return accountCart.id;
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
  }

  private async guestCartId(client: Tx, token: string): Promise<string | null> {
    const cart = await client.cart.findFirst({ where: { token, status: ACTIVE, customerAccountId: null }, select: { id: true } });
    return cart?.id ?? null;
  }

  private async findOrCreate(tx: Tx, owner: CartOwner): Promise<{ cartId: string; newToken: string | null }> {
    const existing = await this.find(owner);
    if (existing) return { cartId: existing, newToken: null };
    const token = this.cookies.newToken();
    const cart = await tx.cart.create({ data: { token, customerAccountId: owner.customer?.id ?? null }, select: { id: true } });
    // An account cart is found through the account, not a cookie.
    return { cartId: cart.id, newToken: owner.customer ? null : token };
  }

  /** The line, if it belongs to the owner's cart. */
  private async requireLine(tx: Tx, owner: CartOwner, lineId: string): Promise<{ cartId: string; variantId: string }> {
    const cartId = await this.find(owner);
    const line = cartId ? await tx.cartItem.findFirst({ where: { id: lineId, cartId }, select: { variantId: true } }) : null;
    if (!cartId || !line) throw new NotFoundException('Cart line not found');
    return { cartId, variantId: line.variantId };
  }

  /** Refuses an unsellable variant or more units than are available; returns the product id. */
  private async checkPurchase(tx: Tx, variantId: string, quantity: number): Promise<string> {
    const variant = await tx.productVariant.findUnique({
      where: { id: variantId },
      select: {
        productId: true,
        deletedAt: true,
        isActive: true,
        trackInventory: true,
        allowBackorder: true,
        product: { select: { status: true, deletedAt: true, publishedAt: true } },
      },
    });
    if (!variant || !isSellable(variant, new Date())) throw notForSale();
    if (variant.trackInventory && !variant.allowBackorder) {
      const level = (await this.inventory.levels([variantId])).get(variantId);
      // The count stays private: the message never says how many are left.
      if ((level?.available ?? 0) < quantity) throw new ConflictException({ message: 'Not enough stock for this quantity', code: 'out_of_stock' });
    }
    return variant.productId;
  }

  /** How many of each variant can be held: what is available for tracked variants without backorder. */
  private async caps(tx: Tx, variantIds: readonly string[]): Promise<Map<string, number>> {
    const variants = await tx.productVariant.findMany({ where: { id: { in: [...variantIds] } }, select: { id: true, trackInventory: true, allowBackorder: true } });
    const levels = await this.inventory.levels(variantIds);
    return new Map(
      variants.map((variant) => [
        variant.id,
        variant.trackInventory && !variant.allowBackorder ? (levels.get(variant.id)?.available ?? 0) : MAX_CART_LINE_QUANTITY,
      ]),
    );
  }

  private async touch(tx: Tx, cartId: string): Promise<void> {
    await tx.cart.update({ where: { id: cartId }, data: { lastActivityAt: new Date() } });
  }
}
