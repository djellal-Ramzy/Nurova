import { HttpStatus } from '@nestjs/common';
import type { AdminProduct, PublicFacets, PublicProductsPage } from '@nuvora/contracts';
import request from 'supertest';
import { DiscountLookupService } from '../src/modules/discounts/discount-lookup.service.js';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

const CHEAP = '1500.00';
const MID = '2000.00';
const DEAR = '4200.00';
/** DEAR after the 20% campaign. */
const DEAR_ON_SALE = '3360.00';
const TWENTY = '20.00';
const STOCK = 5;
const MS_PER_DAY = 86_400_000;
const PRICE_FLOOR = 2000;
/** All three seeded products. */
const ALL = 3;
const TWO = 2;
/** A non-breaking space: SQL trim keeps it, JavaScript trim strips it. */
const NBSP = '\u00a0';

type OptionSeed = { name: string; nameAr: string };
type VariantSeed = { values: readonly string[]; stock: number };
type ProductSeed = { slug: string; price: string; categoryId?: string; options: readonly OptionSeed[]; variants: readonly VariantSeed[] };

/** Filter counts of the shop (spec 7.2): each group counted with every other group applied. */
describe('Catalogue facets (e2e)', () => {
  let ctx: TestContext;
  let manager: string;
  let publisher: string;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const category = async (slug: string, name: string, parentId?: string): Promise<{ id: string }> =>
    (await http().post('/api/categories').set('Authorization', manager).send({ parentId, translations: { ar: { name, slug } } }).expect(HttpStatus.CREATED)).body as { id: string };

  /** A published product whose variants carry one value per option, in the options' order. */
  const product = async (seed: ProductSeed): Promise<AdminProduct> => {
    const translations = { ar: { title: `منتج ${seed.slug}`, slug: seed.slug, description: 'وصف' } };
    const created = (await http().post('/api/products').set('Authorization', manager).send({ translations }).expect(HttpStatus.CREATED)).body as AdminProduct;
    const ref = (optionIndex: number, value: string): string => `${optionIndex}-${value}`;
    await http()
      .put(`/api/products/${created.id}/variants`)
      .set('Authorization', manager)
      .send({
        options: seed.options.map((option, optionIndex) => ({
          ...option,
          values: [...new Set(seed.variants.map((variant) => variant.values[optionIndex]))].map((value) => ({ ref: ref(optionIndex, value), value })),
        })),
        variants: seed.variants.map((variant, index) => ({
          ...(index === 0 ? { id: created.variants[0].id } : {}),
          combination: variant.values.map((value, optionIndex) => ref(optionIndex, value)),
          sku: `SKU-${seed.slug}-${variant.values.join('-')}`,
          price: seed.price,
          stock: variant.stock,
        })),
      })
      .expect(HttpStatus.OK);
    if (seed.categoryId) {
      await http().patch(`/api/products/${created.id}`).set('Authorization', manager).send({ categories: [{ id: seed.categoryId, isPrimary: true }] }).expect(HttpStatus.OK);
    }
    await http().post(`/api/products/${created.id}/publish`).set('Authorization', publisher).expect(HttpStatus.OK);
    return created;
  };

  const attribute = async (body: Record<string, unknown>): Promise<{ id: string; options: { id: string; code: string }[] }> =>
    (await http().post('/api/attributes').set('Authorization', manager).send(body).expect(HttpStatus.CREATED)).body as { id: string; options: { id: string; code: string }[] };

  const facets = async (query: Record<string, unknown> = {}): Promise<PublicFacets> =>
    (await http().get('/api/catalog/facets').query(query).expect(HttpStatus.OK)).body as PublicFacets;

  const list = async (query: Record<string, unknown> = {}): Promise<PublicProductsPage> =>
    (await http().get('/api/catalog/products').query(query).expect(HttpStatus.OK)).body as PublicProductsPage;

  /** Counts of one variant-option group by value key; undefined when the group is absent. */
  const optionCounts = (body: PublicFacets, name: string): Record<string, number> | undefined => {
    const group = body.variantOptions.find((candidate) => candidate.name === name);
    return group ? Object.fromEntries(group.values.map((value) => [value.code, value.count])) : undefined;
  };

  const SIZE = { name: 'Size', nameAr: 'المقاس' };
  const COLOR = { name: 'Color', nameAr: 'اللون' };

  /**
   * vetements (root) > robes, pantalons (empty); maison (empty root).
   * tee-a in robes, 1500, cotton: M/Red (out of stock), L/Black, L/Red.
   * tee-b in vetements, 2000, linen: " size " (another label) M/Black, out of stock.
   * tee-c uncategorised, 4200 with a 20% campaign, washable: S/White/Yes, M/Black/Yes (Engraving only here).
   */
  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    ctx.app.get(DiscountLookupService).forget();
    manager = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'inventory_manager', email: 'stock@nuvora.test' })));
    publisher = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'administrator', email: 'admin@nuvora.test' })));

    const clothes = await category('vetements', 'ملابس');
    const dresses = await category('robes', 'فساتين', clothes.id);
    await category('pantalons', 'سراويل', clothes.id);
    await category('maison', 'منزل');

    const material = await attribute({
      code: 'material',
      kind: 'select',
      filterable: true,
      labelAr: 'الخامة',
      options: [
        { code: 'cotton', labelAr: 'قطن' },
        { code: 'linen', labelAr: 'كتان' },
        { code: 'wool', labelAr: 'صوف' },
      ],
    });
    const washable = await attribute({ code: 'washable', kind: 'boolean', filterable: true, labelAr: 'قابل للغسل' });
    await attribute({ code: 'note', kind: 'text', filterable: true, labelAr: 'ملاحظة' });
    await attribute({ code: 'origin', kind: 'select', filterable: false, labelAr: 'المنشأ', options: [{ code: 'dz', labelAr: 'الجزائر' }] });
    await http()
      .put(`/api/categories/${clothes.id}/attributes`)
      .set('Authorization', manager)
      .send({ items: [{ attributeId: material.id, isRequired: false, position: 0 }] })
      .expect(HttpStatus.OK);

    const teeA = await product({
      slug: 'tee-a',
      price: CHEAP,
      categoryId: dresses.id,
      options: [SIZE, COLOR],
      variants: [
        { values: ['M', 'Red'], stock: 0 },
        { values: ['L', 'Black'], stock: STOCK },
        { values: ['L', 'Red'], stock: STOCK },
      ],
    });
    const teeB = await product({ slug: 'tee-b', price: MID, categoryId: clothes.id, options: [{ name: 'Size', nameAr: 'القياس' }, COLOR], variants: [{ values: ['M', 'Black'], stock: 0 }] });
    // The admin API trims names; a stored name with spaces and another case must still group with "Size".
    await ctx.prisma.productOption.updateMany({ where: { productId: teeB.id, name: 'Size' }, data: { name: ' size ' } });
    const teeC = await product({
      slug: 'tee-c',
      price: DEAR,
      options: [SIZE, COLOR, { name: 'Engraving', nameAr: 'نقش' }],
      variants: [
        { values: ['S', 'White', 'Yes'], stock: STOCK },
        { values: ['M', 'Black', 'Yes'], stock: STOCK },
      ],
    });

    const [cotton, linen] = material.options;
    const optionValue = async (productId: string, optionId: string): Promise<void> => {
      await ctx.prisma.productAttributeValue.create({ data: { productId, attributeId: material.id, options: { create: { optionId } } } });
    };
    await optionValue(teeA.id, cotton.id);
    await optionValue(teeB.id, linen.id);
    await ctx.prisma.productAttributeValue.create({ data: { productId: teeC.id, attributeId: washable.id, booleanValue: true } });

    await ctx.prisma.discount.create({
      data: {
        name: 'eid',
        titleAr: 'عرض العيد',
        slug: 'eid',
        method: 'automatic',
        valueType: 'percentage',
        value: TWENTY,
        appliesTo: 'products',
        showCountdown: false,
        isActive: true,
        startsAt: new Date(Date.now() - MS_PER_DAY),
        endsAt: new Date(Date.now() + MS_PER_DAY),
        products: { create: [{ productId: teeC.id }] },
      },
    });
  });

  it('total equals the product list total for the same filters', async () => {
    const combos: Record<string, unknown>[] = [{}, { option: 'size:m', inStock: true }, { category: 'vetements', filter: 'material:cotton' }, { priceMin: PRICE_FLOOR }];
    const totals = await Promise.all(combos.map(async (query) => [(await facets(query)).total, (await list(query)).total]));
    expect(totals).toEqual([
      [ALL, ALL],
      [1, 1],
      [1, 1],
      [TWO, TWO],
    ]);
  });

  it('a group counts without its own choice', async () => {
    const body = await facets({ option: 'size:m' });
    expect(body.total).toBe(ALL);
    expect(optionCounts(body, 'size')).toEqual({ m: ALL, l: 1, s: 1 });
    expect(optionCounts(body, 'color')).toEqual({ red: 1, black: TWO });
  });

  it('option counts respect the other chosen options', async () => {
    const body = await facets({ option: 'color:black' });
    expect(body.total).toBe(ALL);
    expect(optionCounts(body, 'size')).toEqual({ m: TWO, l: 1 });
    expect(optionCounts(body, 'color')).toEqual({ red: 1, black: ALL, white: 1 });
  });

  it('groups merge names case-insensitively', async () => {
    const body = await facets();
    const size = body.variantOptions.find((group) => group.name === 'size');
    expect(size?.label).toBe('المقاس');
    expect(body.variantOptions.filter((group) => group.name === 'size')).toHaveLength(1);
    expect(size?.values.find((value) => value.code === 'm')).toEqual({ code: 'm', label: 'M', swatchHex: null, count: ALL });
  });

  it('a value key sent back counts what its facet counted, accents and non-breaking spaces included', async () => {
    // The admin API trims; stored text can still carry an accent (case folding depends on the database) or a trailing nbsp.
    await ctx.prisma.productOptionValue.updateMany({ where: { value: 'Red' }, data: { value: 'Écru' } });
    await ctx.prisma.productOptionValue.updateMany({ where: { value: 'White' }, data: { value: `White${NBSP}` } });
    const colors = optionCounts(await facets(), 'color') ?? {};
    expect(Object.keys(colors)).toHaveLength(ALL);
    const checks = await Promise.all(
      Object.entries(colors).map(async ([code, count]) => {
        const query = { option: `color:${code}` };
        return { code, count, facets: (await facets(query)).total, list: (await list(query)).total };
      }),
    );
    checks.forEach((check) => expect(check).toEqual({ code: check.code, count: check.count, facets: check.count, list: check.count }));
  });

  it('a variant-option group needs two products', async () => {
    const body = await facets();
    expect(body.variantOptions.map((group) => group.name).toSorted()).toEqual(['color', 'size']);
  });

  it('attributes on /shop are every filterable option or boolean attribute', async () => {
    const body = await facets();
    expect(body.attributes).toEqual([
      {
        code: 'material',
        label: 'الخامة',
        kind: 'select',
        unit: null,
        options: [
          { code: 'cotton', label: 'قطن', count: 1 },
          { code: 'linen', label: 'كتان', count: 1 },
          { code: 'wool', label: 'صوف', count: 0 },
        ],
      },
      { code: 'washable', label: 'قابل للغسل', kind: 'boolean', unit: null, options: [{ code: 'true', label: '', count: 1 }] },
    ]);
  });

  it('attributes on a category are its lineage attributes', async () => {
    const body = await facets({ category: 'robes' });
    expect(body.total).toBe(1);
    expect(body.attributes.map((group) => group.code)).toEqual(['material']);
    expect(body.attributes[0].options.map((option) => option.count)).toEqual([1, 0, 0]);
  });

  it('categories list children with counts, zero kept', async () => {
    expect((await facets()).categories).toEqual([
      { slug: 'vetements', name: 'ملابس', count: TWO },
      { slug: 'maison', name: 'منزل', count: 0 },
    ]);
    expect((await facets({ category: 'vetements' })).categories).toEqual([
      { slug: 'robes', name: 'فساتين', count: 1 },
      { slug: 'pantalons', name: 'سراويل', count: 0 },
    ]);
    expect((await facets({ filter: 'material:linen' })).categories).toEqual([
      { slug: 'vetements', name: 'ملابس', count: 1 },
      { slug: 'maison', name: 'منزل', count: 0 },
    ]);
  });

  it('price range is payable and ignores the price filter', async () => {
    expect((await facets()).price).toEqual({ min: CHEAP, max: DEAR_ON_SALE });
    const floored = await facets({ priceMin: PRICE_FLOOR });
    expect(floored.total).toBe(TWO);
    expect(floored.price).toEqual({ min: CHEAP, max: DEAR_ON_SALE });
    expect((await facets({ campaign: 'eid' })).price).toEqual({ min: DEAR_ON_SALE, max: DEAR_ON_SALE });
  });

  it('inStock and onSale count without their own flag', async () => {
    expect(await facets()).toMatchObject({ inStock: TWO, onSale: 1 });
    expect(await facets({ inStock: true })).toMatchObject({ total: TWO, inStock: TWO, onSale: 1 });
    expect(await facets({ onSale: true })).toMatchObject({ total: 1, inStock: 1, onSale: 1 });
  });

  it('in stock applies to the variant carrying the chosen option', async () => {
    // tee-a's M is out of stock while its L is in stock: size M in stock is tee-c alone.
    expect((await list({ option: 'size:m', inStock: true })).items.map((card) => card.slug)).toEqual(['tee-c']);
    expect((await facets({ option: 'size:m' })).inStock).toBe(1);
    expect(optionCounts(await facets({ inStock: true }), 'size')).toEqual({ m: 1, l: 1, s: 1 });
  });

  it('keeps a chosen option group that no product carries, at 0', async () => {
    const zero = (name: string) => ({ name, label: name, values: [{ code: 'm', label: 'm', swatchHex: null, count: 0 }] });
    const inEmptyCategory = await facets({ option: 'size:m', category: 'maison' });
    expect(inEmptyCategory.variantOptions).toEqual([zero('size')]);
    const unknownName = await facets({ option: 'fabric:m' });
    expect(unknownName.variantOptions.at(-1)).toEqual(zero('fabric'));
  });

  it('rejects sort on facets', async () => {
    await http().get('/api/catalog/facets').query({ sort: 'newest' }).expect(HttpStatus.BAD_REQUEST);
    await http().get('/api/catalog/facets').query({ page: 1 }).expect(HttpStatus.BAD_REQUEST);
  });

  it('rejects an option without a name on the list', async () => {
    await http().get('/api/catalog/products?option=:m').expect(HttpStatus.BAD_REQUEST);
  });

  it('unknown campaign gives empty facets', async () => {
    const response = await http().get('/api/catalog/facets').query({ campaign: 'inconnu' }).expect(HttpStatus.OK);
    expect(response.headers['cache-control']).toContain('public');
    expect(response.body).toEqual({ total: 0, price: null, categories: [], attributes: [], variantOptions: [], inStock: 0, onSale: 0 });
  });
});
