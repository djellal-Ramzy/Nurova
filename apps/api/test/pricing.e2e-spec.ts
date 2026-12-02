import { BadRequestException } from '@nestjs/common';
import { CartViewService } from '../src/modules/cart/cart-view.service.js';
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

  it('refuses unknown variants and empty orders; never trusts a price from outside', async () => {
    await expect(pricing.priceLines([{ variantId: '00000000-0000-7000-8000-000000000000', quantity: 1 }])).rejects.toBeInstanceOf(BadRequestException);
    await expect(pricing.quote([], { deliveryMode: 'home' }, DESTINATION)).rejects.toBeInstanceOf(BadRequestException);
  });
});
