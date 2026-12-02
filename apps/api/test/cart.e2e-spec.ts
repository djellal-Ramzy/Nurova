import { HttpStatus } from '@nestjs/common';
import { AUTH_CSRF_HEADER, MAX_CART_LINE_QUANTITY, type AdminProduct, type CartView } from '@nuvora/contracts';
import request from 'supertest';
import { PasswordHasherService } from '../src/common/security/password-hasher.service.js';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import { bearer, createTestApp, createUser, login, parseSetCookies, resetDatabase, type TestContext } from './support/harness.js';

const PRICE = '2500.00';
const NEW_PRICE = '2750.00';
const STOCK = 10;
const SMALL_STOCK = 3;
const QUANTITY = 2;
const MORE = 4;
/** More stock than a line may hold. */
const PLENTY = 100;
const PASSWORD = 'Sturdy-Lantern-2026!';
const CART_COOKIE = 'nv_cart';
const CSRF_COOKIE = 'nv_cart_csrf';

/** A browser: keeps the cart cookies between calls and sends the CSRF header. */
type Browser = {
  get: (query?: Record<string, string>) => Promise<request.Response>;
  add: (variantId: string, quantity: number) => request.Test;
  patch: (lineId: string, quantity: number) => request.Test;
  remove: (lineId: string) => request.Test;
  claim: () => request.Test;
  signIn: (authorization: string) => void;
  forgetCsrf: () => void;
  cookies: Map<string, string>;
};

/** The storefront cart: anonymous cookie, live checks, merged into the account on sign-in. */
describe('Cart (e2e)', () => {
  let ctx: TestContext;
  let manager: string;
  let publisher: string;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    manager = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'inventory_manager', email: 'stock@nuvora.test' })));
    publisher = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'administrator', email: 'admin@nuvora.test' })));
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const browser = (): Browser => {
    const cookies = new Map<string, string>();
    let authorization: string | null = null;
    let csrfSent = true;
    const remember = (response: request.Response): request.Response => {
      parseSetCookies(response).forEach((value, name) => (value ? cookies.set(name, value) : cookies.delete(name)));
      return response;
    };
    const send = (test: request.Test): request.Test => {
      const cookieHeader = [...cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
      const withCookies = cookieHeader ? test.set('Cookie', cookieHeader) : test;
      const withCsrf = csrfSent && cookies.get(CSRF_COOKIE) ? withCookies.set(AUTH_CSRF_HEADER, cookies.get(CSRF_COOKIE) ?? '') : withCookies;
      const withAuth = authorization ? withCsrf.set('Authorization', authorization) : withCsrf;
      return withAuth.on('response', remember);
    };
    return {
      cookies,
      get: async (query = {}) => remember(await send(http().get('/api/cart').query(query))),
      add: (variantId, quantity) => send(http().post('/api/cart/items').send({ variantId, quantity })),
      patch: (lineId, quantity) => send(http().patch(`/api/cart/items/${lineId}`).send({ quantity })),
      remove: (lineId) => send(http().delete(`/api/cart/items/${lineId}`)),
      claim: () => send(http().post('/api/cart/claim')),
      signIn: (value) => {
        authorization = value;
      },
      forgetCsrf: () => {
        csrfSent = false;
      },
    };
  };

  /** A published product with one priced variant and stock. */
  const product = async (slug: string, stock = STOCK): Promise<AdminProduct> => {
    const created = (
      await http()
        .post('/api/products')
        .set('Authorization', manager)
        .send({ translations: { ar: { title: `منتج ${slug}`, slug, description: 'وصف' } } })
        .expect(HttpStatus.CREATED)
    ).body as AdminProduct;
    await http()
      .put(`/api/products/${created.id}/variants`)
      .set('Authorization', manager)
      .send({ options: [], variants: [{ id: created.variants[0].id, combination: [], sku: `SKU-${slug}`, price: PRICE, stock }] })
      .expect(HttpStatus.OK);
    await http().post(`/api/products/${created.id}/publish`).set('Authorization', publisher).expect(HttpStatus.OK);
    return created;
  };

  const customer = async (email: string): Promise<string> => {
    await ctx.prisma.customerAccount.create({
      data: {
        email,
        fullName: 'Amina Benali',
        passwordHash: await ctx.app.get(PasswordHasherService).hash(PASSWORD),
        emailVerifiedAt: new Date(),
        onboardingCompletedAt: new Date(),
      },
    });
    const response = await http().post('/api/customer/auth/login').send({ email, password: PASSWORD }).expect(HttpStatus.OK);
    return `Bearer ${String(response.body.accessToken)}`;
  };

  const viewOf = (response: request.Response): CartView => response.body as CartView;

  it('starts empty and sets only the CSRF cookie until something is added', async () => {
    const shopper = browser();
    const empty = viewOf(await shopper.get());
    expect(empty).toEqual({ lines: [], itemCount: 0, subtotal: '0.00', currency: 'DZD', hasIssues: false });
    expect(shopper.cookies.has(CSRF_COOKIE)).toBe(true);
    expect(shopper.cookies.has(CART_COOKIE)).toBe(false);
  });

  it('adds the exact variant, prices it live and adds up repeated adds', async () => {
    const shirt = await product('chemise');
    const shopper = browser();
    await shopper.get();
    const added = viewOf(await shopper.add(shirt.variants[0].id, QUANTITY).expect(HttpStatus.CREATED));
    expect(added).toMatchObject({ itemCount: QUANTITY, subtotal: '5000.00', lines: [{ variantId: shirt.variants[0].id, productSlug: 'chemise', quantity: QUANTITY, unitPrice: PRICE, issue: null }] });
    expect(shopper.cookies.has(CART_COOKIE)).toBe(true);

    await shopper.add(shirt.variants[0].id, 1).expect(HttpStatus.CREATED);
    await ctx.prisma.productVariant.update({ where: { id: shirt.variants[0].id }, data: { price: NEW_PRICE } });
    const read = viewOf(await shopper.get());
    expect(read.lines).toMatchObject([{ quantity: QUANTITY + 1, unitPrice: NEW_PRICE }]);
  });

  it('refuses what cannot be sold: unpublished, inactive, out of stock; backorder is fine', async () => {
    const draft = (await http().post('/api/products').set('Authorization', manager).send({ translations: { ar: { title: 'مسودة', slug: 'brouillon' } } }).expect(HttpStatus.CREATED)).body as AdminProduct;
    const inactive = await product('inactif');
    await http().patch(`/api/variants/${inactive.variants[0].id}`).set('Authorization', manager).send({ isActive: false }).expect(HttpStatus.OK);
    const scarce = await product('rare', SMALL_STOCK);
    const backorder = await product('commande', 0);
    await http().patch(`/api/variants/${backorder.variants[0].id}`).set('Authorization', manager).send({ allowBackorder: true }).expect(HttpStatus.OK);

    const shopper = browser();
    await shopper.get();
    expect((await shopper.add(draft.variants[0].id, 1).expect(HttpStatus.CONFLICT)).body.code).toBe('not_for_sale');
    expect((await shopper.add(inactive.variants[0].id, 1).expect(HttpStatus.CONFLICT)).body.code).toBe('not_for_sale');
    const tooMany = await shopper.add(scarce.variants[0].id, SMALL_STOCK + 1).expect(HttpStatus.CONFLICT);
    expect(tooMany.body.code).toBe('out_of_stock');
    expect(JSON.stringify(tooMany.body)).not.toContain(String(SMALL_STOCK));
    await shopper.add(backorder.variants[0].id, MORE).expect(HttpStatus.CREATED);
  });

  it('caps a line at 20 units', async () => {
    const shirt = await product('chemise', PLENTY);
    const shopper = browser();
    await shopper.get();
    await shopper.add(shirt.variants[0].id, MAX_CART_LINE_QUANTITY + 1).expect(HttpStatus.BAD_REQUEST);
    const line = viewOf(await shopper.add(shirt.variants[0].id, MAX_CART_LINE_QUANTITY).expect(HttpStatus.CREATED)).lines[0];
    expect((await shopper.add(shirt.variants[0].id, 1).expect(HttpStatus.CONFLICT)).body.code).toBe('line_limit');
    await shopper.patch(line.id, MAX_CART_LINE_QUANTITY + 1).expect(HttpStatus.BAD_REQUEST);
  });

  it('requires the CSRF header on every change', async () => {
    const shirt = await product('chemise');
    const shopper = browser();
    await shopper.get();
    shopper.forgetCsrf();
    await shopper.add(shirt.variants[0].id, 1).expect(HttpStatus.FORBIDDEN);
  });

  it('changes and removes lines of its own cart only', async () => {
    const shirt = await product('chemise');
    const shopper = browser();
    await shopper.get();
    const line = viewOf(await shopper.add(shirt.variants[0].id, 1).expect(HttpStatus.CREATED)).lines[0];
    expect(viewOf(await shopper.patch(line.id, MORE).expect(HttpStatus.OK)).lines[0].quantity).toBe(MORE);

    const stranger = browser();
    await stranger.get();
    await stranger.add(shirt.variants[0].id, 1).expect(HttpStatus.CREATED);
    await stranger.patch(line.id, 1).expect(HttpStatus.NOT_FOUND);
    await stranger.remove(line.id).expect(HttpStatus.NOT_FOUND);

    expect(viewOf(await shopper.remove(line.id).expect(HttpStatus.OK)).lines).toEqual([]);
  });

  it('flags lines that became unavailable or exceed the stock, and leaves them out of the total', async () => {
    const shirt = await product('chemise');
    const scarce = await product('rare', STOCK);
    const shopper = browser();
    await shopper.get();
    await shopper.add(shirt.variants[0].id, 1).expect(HttpStatus.CREATED);
    await shopper.add(scarce.variants[0].id, MORE).expect(HttpStatus.CREATED);

    await http().post(`/api/products/${shirt.id}/archive`).set('Authorization', publisher).expect(HttpStatus.OK);
    await ctx.app.get(InventoryService).adjust({ variantId: scarce.variants[0].id, setTo: QUANTITY, reason: 'correction', actorId: null });

    const read = viewOf(await shopper.get());
    expect(read.hasIssues).toBe(true);
    const bySlug = new Map(read.lines.map((line) => [line.productSlug, line]));
    expect(bySlug.get('chemise')).toMatchObject({ issue: 'unavailable', unitPrice: null, lineTotal: '0.00' });
    expect(bySlug.get('rare')).toMatchObject({ issue: 'quantity_reduced', quantity: QUANTITY, lineTotal: '5000.00' });
    expect(read).toMatchObject({ itemCount: QUANTITY, subtotal: '5000.00' });
  });

  describe('signed-in customers', () => {
    it('claim merges the guest cart into the account cart, capped by the stock', async () => {
      const shirt = await product('chemise', SMALL_STOCK);
      const lamp = await product('lampe');
      const authorization = await customer('amina@example.test');

      const phone = browser();
      phone.signIn(authorization);
      await phone.get();
      await phone.add(shirt.variants[0].id, QUANTITY).expect(HttpStatus.CREATED);

      const laptop = browser();
      await laptop.get();
      await laptop.add(shirt.variants[0].id, QUANTITY).expect(HttpStatus.CREATED);
      await laptop.add(lamp.variants[0].id, 1).expect(HttpStatus.CREATED);
      laptop.signIn(authorization);
      const merged = viewOf(await laptop.claim().expect(HttpStatus.OK));
      const bySlug = new Map(merged.lines.map((line) => [line.productSlug, line.quantity]));
      expect(bySlug).toEqual(new Map([['chemise', SMALL_STOCK], ['lampe', 1]]));
      expect(laptop.cookies.has(CART_COOKIE)).toBe(false);

      // The account cart follows the customer to the other device.
      expect(viewOf(await phone.get()).lines).toHaveLength(merged.lines.length);
    });

    it('an expired or invalid customer token is refused, not served a guest cart', async () => {
      const shirt = await product('chemise');
      const shopper = browser();
      await shopper.get();
      shopper.signIn('Bearer expired.or.forged');
      const refused = await shopper.add(shirt.variants[0].id, 1).expect(HttpStatus.UNAUTHORIZED);
      expect(refused.body.code).toBe('invalid_token');
      expect(shopper.cookies.has(CART_COOKIE)).toBe(false);
      expect(await ctx.prisma.cart.count()).toBe(0);
    });

    it('claim needs a customer session', async () => {
      const shopper = browser();
      await shopper.get();
      await shopper.claim().expect(HttpStatus.UNAUTHORIZED);
    });
  });
});
