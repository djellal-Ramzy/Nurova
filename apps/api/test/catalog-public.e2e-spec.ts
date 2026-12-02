import { HttpStatus } from '@nestjs/common';
import type { AdminProduct, PublicCategoryNode, PublicCategoryPage, PublicProductDetail, PublicProductsPage } from '@nuvora/contracts';
import request from 'supertest';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

const CHEAP = '1500.00';
const DEAR = '4200.00';
const COST = '777.77';
const STOCK = 5;
const LOW_THRESHOLD = 2;
const LOW_STOCK = 1;
const MS_PER_DAY = 86_400_000;

/** Keys that must never appear in a public body. */
const PRIVATE_KEYS = ['costPrice', 'onHand', 'reserved', 'lowStockThreshold', 'status', 'deletedAt'];

const keysOf = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.flatMap(keysOf);
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, nested]) => [key, ...keysOf(nested)]);
};

/** The storefront catalogue: published products only, public fields only. */
describe('Public catalogue (e2e)', () => {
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

  type Setup = { price?: string; stock?: number; costPrice?: string; publish?: boolean; categoryId?: string; fr?: { title: string; slug: string } };

  /** A product made through the admin API: Arabic texts, one priced variant, optional stock and French. */
  const product = async (slug: string, title: string, setup: Setup = {}): Promise<AdminProduct> => {
    const translations = { ar: { title, slug, description: `وصف ${title}` }, ...(setup.fr ? { fr: { ...setup.fr, description: `Description ${setup.fr.title}` } } : {}) };
    const created = (await http().post('/api/products').set('Authorization', manager).send({ translations }).expect(HttpStatus.CREATED)).body as AdminProduct;
    await http()
      .put(`/api/products/${created.id}/variants`)
      .set('Authorization', manager)
      .send({
        options: [],
        variants: [{ id: created.variants[0].id, combination: [], sku: `SKU-${slug}`, price: setup.price ?? CHEAP, costPrice: setup.costPrice, stock: setup.stock ?? STOCK }],
      })
      .expect(HttpStatus.OK);
    if (setup.categoryId) {
      await http().patch(`/api/products/${created.id}`).set('Authorization', manager).send({ categories: [{ id: setup.categoryId, isPrimary: true }] }).expect(HttpStatus.OK);
    }
    if (setup.publish ?? true) await http().post(`/api/products/${created.id}/publish`).set('Authorization', publisher).expect(HttpStatus.OK);
    return (await http().get(`/api/products/${created.id}`).set('Authorization', manager).expect(HttpStatus.OK)).body as AdminProduct;
  };

  const category = async (slug: string, name: string, parentId?: string): Promise<{ id: string }> =>
    (await http().post('/api/categories').set('Authorization', manager).send({ parentId, translations: { ar: { name, slug } } }).expect(HttpStatus.CREATED)).body as { id: string };

  const list = async (query: Record<string, unknown> = {}): Promise<PublicProductsPage> =>
    (await http().get('/api/catalog/products').query(query).expect(HttpStatus.OK)).body as PublicProductsPage;

  const detail = (slug: string, locale = 'ar') => http().get(`/api/catalog/products/${slug}`).query({ locale });

  const slugs = (page: PublicProductsPage) => page.items.map((item) => item.slug);

  it('shows only published products: drafts, archived, deleted and future-dated stay hidden', async () => {
    await product('visible', 'ظاهر');
    await product('draft', 'مسودة', { publish: false });
    const archived = await product('archived', 'مؤرشف');
    await http().post(`/api/products/${archived.id}/archive`).set('Authorization', publisher).expect(HttpStatus.OK);
    const deleted = await product('deleted', 'محذوف');
    await http().delete(`/api/products/${deleted.id}`).set('Authorization', publisher).expect(HttpStatus.NO_CONTENT);
    const future = await product('future', 'لاحق');
    await ctx.prisma.product.update({ where: { id: future.id }, data: { publishedAt: new Date(Date.now() + MS_PER_DAY) } });

    expect(slugs(await list())).toEqual(['visible']);
    await detail('visible').expect(HttpStatus.OK);
    await Promise.all(['draft', 'archived', 'deleted', 'future'].map((slug) => detail(slug).expect(HttpStatus.NOT_FOUND)));
  });

  it('never exposes cost prices or stock counts', async () => {
    await product('robe', 'فستان', { costPrice: COST });
    const bodies = [await list(), (await detail('robe').expect(HttpStatus.OK)).body];
    bodies.forEach((body) => {
      const keys = keysOf(body);
      expect(keys.filter((key) => PRIVATE_KEYS.includes(key))).toEqual([]);
      expect(JSON.stringify(body)).not.toContain(COST);
      expect(JSON.stringify(body)).not.toContain(`"available":${STOCK}`);
    });
  });

  it('flags availability without counts: out of stock, few left, backorder', async () => {
    const out = await product('epuise', 'نفد', { stock: 0 });
    const few = await product('peu', 'قليل', { stock: LOW_STOCK });
    await http().patch(`/api/inventory/items/${few.variants[0].id}`).set('Authorization', manager).send({ lowStockThreshold: LOW_THRESHOLD }).expect(HttpStatus.OK);
    const backorder = await product('commande', 'طلب مسبق', { stock: 0 });
    await http().patch(`/api/variants/${backorder.variants[0].id}`).set('Authorization', manager).send({ allowBackorder: true }).expect(HttpStatus.OK);

    expect((await detail('epuise').expect(HttpStatus.OK)).body).toMatchObject({ available: false, variants: [{ id: out.variants[0].id, available: false, lowStock: false }] });
    expect((await detail('peu').expect(HttpStatus.OK)).body.variants[0]).toMatchObject({ available: true, lowStock: true });
    expect((await detail('commande').expect(HttpStatus.OK)).body.variants[0]).toMatchObject({ available: true });
    expect(slugs(await list({ inStock: true })).toSorted()).toEqual(['commande', 'peu']);
  });

  describe('languages', () => {
    it('falls back to Arabic, not indexed, when French is missing', async () => {
      await product('robe', 'فستان');
      const body = (await detail('robe', 'fr').expect(HttpStatus.OK)).body as PublicProductDetail;
      expect(body).toMatchObject({ contentLocale: 'ar', indexable: false, canonicalSlug: 'robe', title: 'فستان', alternates: { ar: 'robe' } });
      expect(body.alternates.fr).toBeUndefined();
      expect((await list({ locale: 'fr' })).items[0]).toMatchObject({ slug: 'robe', contentLocale: 'ar', title: 'فستان' });
    });

    it('answers the slug of another language with the canonical one', async () => {
      await product('robe', 'فستان', { fr: { title: 'Robe', slug: 'robe-fr' } });
      const fromArabicSlug = (await detail('robe', 'fr').expect(HttpStatus.OK)).body as PublicProductDetail;
      expect(fromArabicSlug).toMatchObject({ canonicalSlug: 'robe-fr', contentLocale: 'fr', indexable: true, title: 'Robe', alternates: { ar: 'robe', fr: 'robe-fr' } });
      const fromFrenchSlug = (await detail('robe-fr', 'ar').expect(HttpStatus.OK)).body as PublicProductDetail;
      expect(fromFrenchSlug).toMatchObject({ canonicalSlug: 'robe', contentLocale: 'ar' });
    });
  });

  it('filters by category (sub-categories included), price, attribute and searches titles', async () => {
    const clothes = await category('vetements', 'ملابس');
    const dresses = await category('robes', 'فساتين', clothes.id);
    const material = (
      await http()
        .post('/api/attributes')
        .set('Authorization', manager)
        .send({ code: 'material', kind: 'select', filterable: true, labelAr: 'الخامة', options: [{ code: 'cotton', labelAr: 'قطن' }, { code: 'linen', labelAr: 'كتان' }] })
        .expect(HttpStatus.CREATED)
    ).body as { id: string; options: { id: string; code: string }[] };
    await http()
      .put(`/api/categories/${clothes.id}/attributes`)
      .set('Authorization', manager)
      .send({ items: [{ attributeId: material.id, isRequired: false, position: 0 }] })
      .expect(HttpStatus.OK);
    const summer = await product('robe-ete', 'فستان صيفي', { categoryId: dresses.id, price: CHEAP });
    await product('manteau', 'معطف', { categoryId: clothes.id, price: DEAR });
    await product('lampe', 'مصباح', { price: DEAR });
    const [cotton] = material.options;
    await http()
      .put(`/api/products/${summer.id}/attributes`)
      .set('Authorization', manager)
      .send({ values: [{ attributeId: material.id, optionIds: [cotton.id] }] })
      .expect(HttpStatus.OK);

    expect(slugs(await list({ category: 'vetements', sort: 'price_asc' }))).toEqual(['robe-ete', 'manteau']);
    expect(slugs(await list({ priceMax: '2000' }))).toEqual(['robe-ete']);
    expect(slugs(await list({ sort: 'price_desc', priceMin: '2000' })).toSorted()).toEqual(['lampe', 'manteau']);
    expect(slugs(await list({ filter: 'material:cotton' }))).toEqual(['robe-ete']);
    expect(slugs(await list({ q: 'صيفي' }))).toEqual(['robe-ete']);

    const page = (await http().get('/api/catalog/categories/vetements').expect(HttpStatus.OK)).body as PublicCategoryPage;
    expect(page).toMatchObject({ name: 'ملابس', children: [{ slug: 'robes' }], filters: [{ code: 'material', options: [{ code: 'cotton' }, { code: 'linen' }] }] });
    const dressesPage = (await http().get('/api/catalog/categories/robes').expect(HttpStatus.OK)).body as PublicCategoryPage;
    expect(dressesPage.breadcrumbs.map((link) => link.slug)).toEqual(['vetements', 'robes']);
  });

  it('lists the active category tree', async () => {
    const clothes = await category('vetements', 'ملابس');
    await category('robes', 'فساتين', clothes.id);
    const hidden = await category('cache', 'مخفي');
    await http().patch(`/api/categories/${hidden.id}`).set('Authorization', manager).send({ isActive: false }).expect(HttpStatus.OK);
    const tree = (await http().get('/api/catalog/categories').expect(HttpStatus.OK)).body as PublicCategoryNode[];
    expect(tree).toMatchObject([{ slug: 'vetements', name: 'ملابس', children: [{ slug: 'robes', children: [] }] }]);
    await http().get('/api/catalog/categories/cache').expect(HttpStatus.NOT_FOUND);
  });

  it('shows chosen related products, else others of the same category, published only', async () => {
    const clothes = await category('vetements', 'ملابس');
    const main = await product('robe', 'فستان', { categoryId: clothes.id });
    const chosen = await product('jupe', 'تنورة');
    await product('manteau', 'معطف', { categoryId: clothes.id });
    await product('brouillon', 'مسودة', { categoryId: clothes.id, publish: false });

    expect((await detail('robe').expect(HttpStatus.OK)).body.related.map((card: { slug: string }) => card.slug)).toEqual(['manteau']);
    await http().patch(`/api/products/${main.id}`).set('Authorization', manager).send({ related: [chosen.id] }).expect(HttpStatus.OK);
    expect((await detail('robe').expect(HttpStatus.OK)).body.related.map((card: { slug: string }) => card.slug)).toEqual(['jupe']);
  });

  it('resolves a slug in the requested language first, then Arabic', async () => {
    // A slug is unique per language only: two products may share it across languages.
    await product('chemise-blanche', 'قميص أبيض');
    await product('qamis', 'قميص آخر', { fr: { title: 'Chemise blanche', slug: 'chemise-blanche' } });
    expect((await detail('chemise-blanche', 'fr').expect(HttpStatus.OK)).body).toMatchObject({ title: 'Chemise blanche', canonicalSlug: 'chemise-blanche' });
    expect((await detail('chemise-blanche', 'ar').expect(HttpStatus.OK)).body).toMatchObject({ title: 'قميص أبيض', canonicalSlug: 'chemise-blanche' });

    const arabicOnly = await category('robes', 'فساتين');
    const other = (await http().post('/api/categories').set('Authorization', manager).send({ translations: { ar: { name: 'أخرى', slug: 'autres' }, fr: { name: 'Robes', slug: 'robes' } } }).expect(HttpStatus.CREATED)).body as { id: string };
    expect(arabicOnly.id).not.toBe(other.id);
    expect((await http().get('/api/catalog/categories/robes').query({ locale: 'fr' }).expect(HttpStatus.OK)).body.name).toBe('Robes');
    expect((await http().get('/api/catalog/categories/robes').query({ locale: 'ar' }).expect(HttpStatus.OK)).body.name).toBe('فساتين');
  });

  it('hides a published product that has no active variant left', async () => {
    const shirt = await product('chemise', 'قميص');
    await http().patch(`/api/variants/${shirt.variants[0].id}`).set('Authorization', manager).send({ isActive: false }).expect(HttpStatus.OK);
    await detail('chemise').expect(HttpStatus.NOT_FOUND);
    expect(slugs(await list())).toEqual([]);
  });

  it('is public and cacheable', async () => {
    await product('robe', 'فستان');
    const response = await http().get('/api/catalog/products').expect(HttpStatus.OK);
    expect(response.headers['cache-control']).toContain('public');
    await http().get('/api/catalog/products/robe').query({ locale: 'de' }).expect(HttpStatus.BAD_REQUEST);
  });
});
