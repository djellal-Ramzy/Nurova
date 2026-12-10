import { BadRequestException } from '@nestjs/common';
import { CartViewService } from '../src/modules/cart/cart-view.service.js';
import { DiscountLookupService } from '../src/modules/discounts/discount-lookup.service.js';
import { PricingService } from '../src/modules/pricing/pricing.service.js';
import { createTestApp, resetDatabase, type TestContext } from './support/harness.js';

/** Made-up codes (not official) used only here. */
const WILAYA_ID = 96;
const COMMUNE_ID = 9601;
const DESTINATION = { wilayaId: WILAYA_ID, communeId: COMMUNE_ID };
const DEFAULT_WEIGHT = 1000;
const SHIRT_WEIGHT = 300;
const DUO = 2;
const TRIO = 3;
const ONE_SECOND_MS = 1000;

/** Cart and checkout price the same way: tiers, weights, free shipping, all from one service. */
describe('Pricing (e2e)', () => {
  let ctx: TestContext;
  let pricing: PricingService;
  let carts: CartViewService;
  let providerId: string;
  let connectionId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    pricing = ctx.app.get(PricingService);
    carts = ctx.app.get(CartViewService);
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.wilaya.upsert({ where: { id: WILAYA_ID }, update: {}, create: { id: WILAYA_ID, code: String(WILAYA_ID), nameFr: 'Test prix', nameAr: 'أسعار' } });
    await ctx.prisma.commune.upsert({ where: { id: COMMUNE_ID }, update: {}, create: { id: COMMUNE_ID, wilayaId: WILAYA_ID, nameFr: 'Prix', nameAr: 'سعر' } });
    providerId = (await ctx.prisma.deliveryProvider.findUniqueOrThrow({ where: { code: 'yalidine' } })).id;
    connectionId = (await ctx.prisma.deliveryProviderAccount.create({ data: { providerId, label: 'Yalidine (manual)', connectionMode: 'manual', status: 'connected', isDefault: true } })).id;
    await ctx.prisma.providerLocationMapping.create({
      data: { providerId, accountId: connectionId, wilayaId: WILAYA_ID, communeId: null, externalCode: String(WILAYA_ID), status: 'confirmed', matchMethod: 'manual', source: 'manual', isDeliverable: true, supportsHome: true, supportsStopDesk: true },
    });
    await ctx.prisma.shippingRate.create({ data: { providerId, accountId: connectionId, wilayaId: WILAYA_ID, deliveryMode: 'home', customerFee: '600.00', carrierCost: '450.00', source: 'manual' } });
  });

  afterAll(async () => {
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.storeSetting.deleteMany();
    await resetDatabase(ctx.prisma);
    await ctx.prisma.commune.deleteMany({ where: { id: COMMUNE_ID } });
    await ctx.prisma.wilaya.deleteMany({ where: { id: WILAYA_ID } });
    await ctx.app.close();
  });

  /** A published product with one variant (stock not tracked) and optional tiers. */
  const product = async (slug: string, options: { price: string; weightGrams: number | null; tiers?: { minQty: number; unitPrice: string; isActive?: boolean }[] }) => {
    const created = await ctx.prisma.product.create({
      data: {
        status: 'active',
        publishedAt: new Date(Date.now() - ONE_SECOND_MS),
        translations: { create: { locale: 'ar', title: `منتج ${slug}`, slug } },
        variants: { create: { sku: `SKU-${slug}`, title: 'Default', price: options.price, weightGrams: options.weightGrams, trackInventory: false } },
        quantityTiers: { create: options.tiers ?? [] },
      },
      include: { variants: true },
    });
    return { productId: created.id, variantId: created.variants[0].id };
  };

  const cartWith = async (lines: { productId: string; variantId: string; quantity: number }[]) => {
    const cart = await ctx.prisma.cart.create({ data: { token: `token-${Date.now()}-${Math.random()}`, items: { create: lines } } });
    return cart.id;
  };

  it('cart total equals quote subtotal, tiers included', async () => {
    const shirt = await product('pricing-shirt', { price: '2500.00', weightGrams: SHIRT_WEIGHT, tiers: [{ minQty: DUO, unitPrice: '2150.00' }, { minQty: TRIO, unitPrice: '1900.00', isActive: false }] });
    const cap = await product('pricing-cap', { price: '900.00', weightGrams: SHIRT_WEIGHT });
    const lines = [
      { ...shirt, quantity: TRIO },
      { ...cap, quantity: 1 },
    ];
    const view = await carts.view(await cartWith(lines), 'ar');
    expect(view.lines.map((line) => line.unitPrice)).toEqual(['2150.00', '900.00']);
    expect(view.subtotal).toBe('7350.00');

    const quote = await pricing.quote(lines, { deliveryMode: 'home' }, DESTINATION);
    expect(quote.subtotal).toBe(view.subtotal);
    expect(quote).toMatchObject({ shippingFee: '600.00', discountTotal: '0.00', total: '7950.00', totalWeightGrams: SHIRT_WEIGHT * (TRIO + 1), weightSource: 'variants' });
    expect(quote.shipping).toMatchObject({ connectionId, deliveryMode: 'home', fee: '600.00', weightGrams: SHIRT_WEIGHT * (TRIO + 1), weightSource: 'variants' });
  });

  it('free shipping threshold uses the tier-priced subtotal', async () => {
    await ctx.prisma.shippingRule.create({ data: { providerId, freeShippingMin: '4300.00' } });
    const shirt = await product('pricing-free', { price: '2500.00', weightGrams: SHIRT_WEIGHT, tiers: [{ minQty: DUO, unitPrice: '2150.00' }] });
    const reached = await pricing.quote([{ variantId: shirt.variantId, quantity: DUO }], { deliveryMode: 'home' }, DESTINATION);
    expect(reached).toMatchObject({ subtotal: '4300.00', shippingFee: '0.00', total: '4300.00', shipping: { freeShipping: true } });

    const below = await pricing.quote([{ variantId: shirt.variantId, quantity: 1 }], { deliveryMode: 'home' }, DESTINATION);
    expect(below).toMatchObject({ subtotal: '2500.00', shippingFee: '600.00', total: '3100.00', shipping: { freeShipping: false } });
  });

  it('default weight used and flagged, from the store setting', async () => {
    const unweighed = await product('pricing-unweighed', { price: '1200.00', weightGrams: null });
    const quote = await pricing.quote([{ variantId: unweighed.variantId, quantity: DUO }], { deliveryMode: 'home' }, DESTINATION);
    expect(quote.lines[0]).toMatchObject({ unitWeightGrams: DEFAULT_WEIGHT, weightIsDefault: true });
    expect(quote.shipping).toMatchObject({ weightGrams: DEFAULT_WEIGHT * DUO, weightSource: 'default' });
  });

  describe('discounts', () => {
    const DAY_MS = 86_400_000;
    const GUESS_LIMIT = 10;
    const USED_ONCE = 1;
    const HOME = { deliveryMode: 'home' } as const;
    const past = (): Date => new Date(Date.now() - DAY_MS);
    const future = (): Date => new Date(Date.now() + DAY_MS);

    type DiscountSeed = Partial<{
      method: string;
      valueType: string;
      value: string | null;
      minSubtotal: string;
      appliesTo: string;
      startsAt: Date;
      endsAt: Date;
      usageLimit: number;
      usageCount: number;
      customerScope: string;
      code: string;
      couponExpiresAt: Date;
      slug: string;
    }>;

    const discount = async (name: string, seed: DiscountSeed = {}) =>
      ctx.prisma.discount.create({
        data: {
          name,
          titleAr: name,
          method: seed.method ?? (seed.code ? 'code' : 'automatic'),
          valueType: seed.valueType ?? 'percentage',
          value: seed.value === undefined ? '10.00' : seed.value,
          minSubtotal: seed.minSubtotal,
          appliesTo: seed.appliesTo ?? 'order',
          startsAt: seed.startsAt,
          endsAt: seed.endsAt,
          usageLimit: seed.usageLimit,
          usageCount: seed.usageCount,
          customerScope: seed.customerScope,
          slug: seed.slug,
          coupons: seed.code ? { create: { code: seed.code, expiresAt: seed.couponExpiresAt } } : undefined,
        },
      });

    const basket = async () => [{ variantId: (await product(`disc-${Math.random()}`, { price: '5000.00', weightGrams: SHIRT_WEIGHT })).variantId, quantity: 1 }];

    it('automatic 10% applies', async () => {
      await discount('Automatic ten');
      const quote = await pricing.quote(await basket(), HOME, DESTINATION);
      expect(quote).toMatchObject({ subtotal: '5000.00', discountTotal: '500.00', shippingFee: '600.00', total: '5100.00', coupon: null });
      expect(quote.discount).toMatchObject({ amount: '500.00', code: null, label: 'Automatic ten', target: 'order', conditional: false });
    });

    it('code beats smaller automatic', async () => {
      await discount('Automatic five', { value: '5.00' });
      await discount('Code fifteen', { value: '15.00', code: 'AMINA15' });
      const quote = await pricing.quote(await basket(), HOME, DESTINATION, { couponCode: ' amina15 ' });
      expect(quote.discount).toMatchObject({ amount: '750.00', code: 'AMINA15' });
      expect(quote.coupon).toEqual({ code: 'AMINA15', status: 'applied', missingAmount: null });
      expect(quote.total).toBe('4850.00');
    });

    it('smaller code → better_offer_applied', async () => {
      await discount('Automatic twenty', { value: '20.00' });
      await discount('Code five', { value: '5.00', code: 'SMALL5' });
      const quote = await pricing.quote(await basket(), HOME, DESTINATION, { couponCode: 'SMALL5' });
      expect(quote.discount).toMatchObject({ amount: '1000.00', code: null });
      expect(quote.coupon?.status).toBe('better_offer_applied');
    });

    it('unknown, expired, not started and used up codes', async () => {
      await discount('Ended', { code: 'ENDED', endsAt: past() });
      await discount('Coupon expired', { code: 'OLDCODE', couponExpiresAt: past() });
      await discount('Later', { code: 'LATER', startsAt: future() });
      await discount('Used', { code: 'USED', usageLimit: USED_ONCE, usageCount: USED_ONCE });
      const lines = await basket();
      const statusOf = async (code: string) => (await pricing.quote(lines, HOME, DESTINATION, { couponCode: code })).coupon?.status;
      expect(await statusOf('NOPE')).toBe('unknown');
      expect(await statusOf('ENDED')).toBe('expired');
      expect(await statusOf('OLDCODE')).toBe('expired');
      expect(await statusOf('LATER')).toBe('not_started');
      expect(await statusOf('USED')).toBe('used_up');
      expect((await pricing.quote(lines, HOME, DESTINATION, { couponCode: 'USED' })).discountTotal).toBe('0.00');
    });

    it('min_subtotal with missingAmount', async () => {
      await discount('Big baskets', { code: 'BIG', minSubtotal: '8000.00' });
      const quote = await pricing.quote(await basket(), HOME, DESTINATION, { couponCode: 'BIG' });
      expect(quote.coupon).toEqual({ code: 'BIG', status: 'min_subtotal', missingAmount: '3000.00' });
      expect(quote.discount).toBeNull();
    });

    it('free_shipping equals fee', async () => {
      await discount('Free delivery', { valueType: 'free_shipping', value: null, code: 'SHIPFREE' });
      const quote = await pricing.quote(await basket(), HOME, DESTINATION, { couponCode: 'SHIPFREE' });
      expect(quote).toMatchObject({ shippingFee: '600.00', discountTotal: '600.00', total: '5000.00' });
      expect(quote.discount).toMatchObject({ amount: '600.00', target: 'shipping' });
    });

    it('a phone rule shows as conditional until the phone is known', async () => {
      await discount('First order', { customerScope: 'first_order' });
      const quote = await pricing.quote(await basket(), HOME, DESTINATION);
      expect(quote.discount).toMatchObject({ amount: '500.00', conditional: true });
    });

    it('guessing: after 10 unknown codes from one IP, codes are ignored', async () => {
      await discount('Real', { code: 'REALCODE' });
      const lines = await basket();
      const ipHash = `guess-${Math.random()}`;
      const misses = Array.from({ length: GUESS_LIMIT }, (_, index) => `WRONG${index}`);
      await misses.reduce(async (previous, code) => {
        await previous;
        await pricing.quote(lines, HOME, DESTINATION, { couponCode: code, ipHash });
      }, Promise.resolve());
      const blocked = await pricing.quote(lines, HOME, DESTINATION, { couponCode: 'REALCODE', ipHash });
      expect(blocked.coupon?.status).toBe('unknown');
      expect(blocked.discount).toBeNull();
      const otherIp = await pricing.quote(lines, HOME, DESTINATION, { couponCode: 'REALCODE', ipHash: `other-${Math.random()}` });
      expect(otherIp.coupon?.status).toBe('applied');
    });

    it('guessing: the same unknown code repeated (re-quotes after an address change) never blocks', async () => {
      await discount('Real', { code: 'REALCODE' });
      const lines = await basket();
      const ipHash = `typo-${Math.random()}`;
      const requotes = Array.from({ length: GUESS_LIMIT + 2 }, () => 'TYPO10');
      await requotes.reduce(async (previous, code) => {
        await previous;
        await pricing.quote(lines, HOME, DESTINATION, { couponCode: code, ipHash });
      }, Promise.resolve());
      const fixed = await pricing.quote(lines, HOME, DESTINATION, { couponCode: 'REALCODE', ipHash });
      expect(fixed.coupon?.status).toBe('applied');
    });

    it('cart and quote price a live campaign alike', async () => {
      const lookup = ctx.app.get(DiscountLookupService);
      await discount('Eid sale', { appliesTo: 'store', valueType: 'percentage', value: '20.00', startsAt: past(), endsAt: future(), slug: 'eid-sale' });
      lookup.forget();
      const shirt = await product('campaign-shirt', { price: '2500.00', weightGrams: SHIRT_WEIGHT });
      const view = await carts.view(await cartWith([{ ...shirt, quantity: DUO }]), 'ar');
      // The struck price of a campaign line is the variant price (or its compare-at price when higher).
      expect(view.lines[0]).toMatchObject({ unitPrice: '2000.00', compareAtPrice: '2500.00', lineTotal: '4000.00', campaign: { label: 'Eid sale', slug: 'eid-sale' } });
      const quote = await pricing.quote([{ variantId: shirt.variantId, quantity: DUO }], HOME, DESTINATION);
      expect(quote).toMatchObject({ subtotal: view.subtotal, discountTotal: '0.00' });
      expect(quote.lines[0].campaign).toMatchObject({ slug: 'eid-sale', saving: '1000.00' });
      await ctx.prisma.discount.deleteMany();
      lookup.forget();
    });
  });

  it('refuses unknown variants and empty orders; never trusts a price from outside', async () => {
    await expect(pricing.priceLines([{ variantId: '00000000-0000-7000-8000-000000000000', quantity: 1 }])).rejects.toBeInstanceOf(BadRequestException);
    await expect(pricing.quote([], { deliveryMode: 'home' }, DESTINATION)).rejects.toBeInstanceOf(BadRequestException);
  });
});
