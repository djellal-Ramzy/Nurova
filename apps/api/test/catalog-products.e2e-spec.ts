import { HttpStatus } from '@nestjs/common';
import type { AdminProduct, AdminProductsPage } from '@nuvora/contracts';
import request from 'supertest';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

const CHEAP = '1500.00';
const MID = '3200.00';
const DEAR = '9900.00';
const STOCK = 4;
const PAGE_SIZE = 2;
const TOO_MANY_RELATED = 13;
const PRODUCTS_IN_LIST = 3;

/** Back-office products: drafts, translations, publishing, soft delete, the list. */
describe('Catalogue products (e2e)', () => {
  let ctx: TestContext;
  let writer: string;
  let publisher: string;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    writer = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'inventory_manager', email: 'writer@nuvora.test' })));
    publisher = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'administrator', email: 'admin@nuvora.test' })));
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const create = (body: Record<string, unknown>, authorization = writer) =>
    http().post('/api/products').set('Authorization', authorization).send(body);

  const product = async (slug: string, title = `منتج ${slug}`): Promise<AdminProduct> =>
    (await create({ translations: { ar: { title, slug } } }).expect(HttpStatus.CREATED)).body as AdminProduct;

  /** Prices the hidden default variant and makes it sellable (the matrix arrives with Task 5). */
  const price = async (item: AdminProduct, amount: string, sku?: string) =>
    ctx.prisma.productVariant.update({ where: { id: item.variants[0].id }, data: { price: amount, isActive: true, ...(sku ? { sku } : {}) } });

  const list = async (query: Record<string, unknown> = {}): Promise<AdminProductsPage> =>
    (await http().get('/api/products').query(query).set('Authorization', writer).expect(HttpStatus.OK)).body as AdminProductsPage;

  const ids = (page: AdminProductsPage) => page.items.map((item) => item.id);

  describe('drafts', () => {
    it('creates a draft from the Arabic title and slug, with a hidden unpriced default variant', async () => {
      const created = await product('robe-ete', 'فستان صيفي');
      expect(created).toMatchObject({ status: 'draft', hasVariants: false, publishedAt: null, translations: { ar: { title: 'فستان صيفي', slug: 'robe-ete' } } });
      expect(created.variants).toHaveLength(1);
      expect(created.variants[0]).toMatchObject({ price: '0.00', isActive: false, optionValueIds: [], inventory: { onHand: 0 } });
    });

    it('requires the Arabic title and a Latin slug', async () => {
      await create({ translations: { fr: { title: 'Robe', slug: 'robe' } } }).expect(HttpStatus.BAD_REQUEST);
      await create({ translations: { ar: { title: 'فستان', slug: 'فستان' } } }).expect(HttpStatus.BAD_REQUEST);
      await create({ translations: { ar: { title: '', slug: 'robe' } } }).expect(HttpStatus.BAD_REQUEST);
    });

    it('refuses a slug already used in the same language', async () => {
      await product('robe');
      const taken = await create({ translations: { ar: { title: 'أخرى', slug: 'robe' } } }).expect(HttpStatus.CONFLICT);
      expect(taken.body.code).toBe('slug_taken');
    });

    it('writes French and English independently and never copies Arabic into them', async () => {
      const created = await product('robe');
      expect(created.translations.fr).toBeUndefined();
      const withFrench = await http()
        .put(`/api/products/${created.id}/translations/fr`)
        .set('Authorization', writer)
        .send({ title: 'Robe d’été', slug: 'robe-ete-fr', description: 'Coton léger.' })
        .expect(HttpStatus.OK);
      expect(withFrench.body.translations).toMatchObject({ ar: { slug: 'robe' }, fr: { title: 'Robe d’été', description: 'Coton léger.' } });
      expect(withFrench.body.translations.en).toBeUndefined();

      const removed = await http().delete(`/api/products/${created.id}/translations/fr`).set('Authorization', writer).expect(HttpStatus.OK);
      expect(removed.body.translations.fr).toBeUndefined();
      await http().delete(`/api/products/${created.id}/translations/ar`).set('Authorization', writer).expect(HttpStatus.BAD_REQUEST);
    });

    it('edits type, brand, tags, categories with a primary, and related products', async () => {
      const created = await product('robe');
      const other = await product('jupe');
      const clothes = await ctx.prisma.category.create({ data: { path: '', translations: { create: { locale: 'ar', name: 'ملابس', slug: 'vetements' } } } });
      const updated = await http()
        .patch(`/api/products/${created.id}`)
        .set('Authorization', writer)
        .send({ typeName: 'Robe', brand: 'Nuvora', tags: ['été', 'coton', 'été'], categories: [{ id: clothes.id, isPrimary: true }], related: [other.id] })
        .expect(HttpStatus.OK);
      expect(updated.body).toMatchObject({
        typeName: 'Robe',
        brand: 'Nuvora',
        tags: ['coton', 'été'],
        categories: [{ id: clothes.id, isPrimary: true, name: 'ملابس' }],
        related: [{ id: other.id, status: 'draft' }],
      });

      await http().patch(`/api/products/${created.id}`).set('Authorization', writer).send({ related: [created.id] }).expect(HttpStatus.BAD_REQUEST);
      const tooMany = Array.from({ length: TOO_MANY_RELATED }, () => other.id);
      await http().patch(`/api/products/${created.id}`).set('Authorization', writer).send({ related: tooMany }).expect(HttpStatus.BAD_REQUEST);
    });

    it('drops attribute values a category change makes inapplicable', async () => {
      const created = await product('robe');
      const material = await ctx.prisma.attributeDefinition.create({ data: { code: 'material', kind: 'text', labelAr: 'الخامة' } });
      const clothes = await ctx.prisma.category.create({
        data: { path: '', translations: { create: { locale: 'ar', name: 'ملابس', slug: 'vetements' } }, attributes: { create: { attributeId: material.id } } },
      });
      await http().patch(`/api/products/${created.id}`).set('Authorization', writer).send({ categories: [{ id: clothes.id, isPrimary: true }] }).expect(HttpStatus.OK);
      await ctx.prisma.productAttributeValue.create({ data: { productId: created.id, attributeId: material.id, textAr: 'قطن' } });

      await http().patch(`/api/products/${created.id}`).set('Authorization', writer).send({ categories: [] }).expect(HttpStatus.OK);
      expect(await ctx.prisma.productAttributeValue.count({ where: { productId: created.id } })).toBe(0);
    });
  });

  describe('publishing', () => {
    it('lists what is missing, then publishes once the requirements are met', async () => {
      const created = await product('robe');
      const missing = await http().post(`/api/products/${created.id}/publish`).set('Authorization', publisher).expect(HttpStatus.CONFLICT);
      expect(missing.body).toMatchObject({ code: 'publish_requirements', missing: ['description', 'priced_variant'] });

      const material = await ctx.prisma.attributeDefinition.create({ data: { code: 'material', kind: 'text', labelAr: 'الخامة' } });
      const clothes = await ctx.prisma.category.create({
        data: {
          path: '',
          translations: { create: { locale: 'ar', name: 'ملابس', slug: 'vetements' } },
          attributes: { create: { attributeId: material.id, isRequired: true } },
        },
      });
      await http().patch(`/api/products/${created.id}`).set('Authorization', writer).send({ categories: [{ id: clothes.id, isPrimary: true }] }).expect(HttpStatus.OK);
      await http()
        .put(`/api/products/${created.id}/translations/ar`)
        .set('Authorization', writer)
        .send({ title: 'فستان', slug: 'robe', description: 'قطن خفيف.' })
        .expect(HttpStatus.OK);
      await price(created, CHEAP);
      const attributeMissing = await http().post(`/api/products/${created.id}/publish`).set('Authorization', publisher).expect(HttpStatus.CONFLICT);
      expect(attributeMissing.body.missing).toEqual(['attribute:material']);

      await ctx.prisma.productAttributeValue.create({ data: { productId: created.id, attributeId: material.id, textAr: 'قطن' } });
      const published = await http().post(`/api/products/${created.id}/publish`).set('Authorization', publisher).expect(HttpStatus.OK);
      expect(published.body.status).toBe('active');
      expect(published.body.publishedAt).not.toBeNull();

      const archived = await http().post(`/api/products/${created.id}/archive`).set('Authorization', publisher).expect(HttpStatus.OK);
      expect(archived.body.status).toBe('archived');
    });

    it('bulk status publishes what it can and reports the rest', async () => {
      const ready = await product('pret');
      const notReady = await product('brouillon');
      await http()
        .put(`/api/products/${ready.id}/translations/ar`)
        .set('Authorization', writer)
        .send({ title: 'جاهز', slug: 'pret', description: 'وصف.' })
        .expect(HttpStatus.OK);
      await price(ready, CHEAP);
      const result = await http()
        .post('/api/products/bulk/status')
        .set('Authorization', publisher)
        .send({ ids: [ready.id, notReady.id], status: 'active' })
        .expect(HttpStatus.OK);
      expect(result.body).toEqual({ updated: [ready.id], refused: [{ id: notReady.id, missing: ['description', 'priced_variant'] }] });
    });
  });

  describe('deletion', () => {
    it('soft-deletes: the product disappears from the list and frees its slug', async () => {
      const created = await product('robe');
      await http().delete(`/api/products/${created.id}`).set('Authorization', publisher).expect(HttpStatus.NO_CONTENT);
      await http().get(`/api/products/${created.id}`).set('Authorization', writer).expect(HttpStatus.NOT_FOUND);
      expect((await list()).total).toBe(0);
      expect(await ctx.prisma.product.count({ where: { id: created.id } })).toBe(1);
      await product('robe');
    });

    it('bulk delete removes several at once', async () => {
      const first = await product('un');
      const second = await product('deux');
      const kept = await product('trois');
      await http().post('/api/products/bulk/delete').set('Authorization', publisher).send({ ids: [first.id, second.id] }).expect(HttpStatus.OK);
      expect(ids(await list())).toEqual([kept.id]);
    });
  });

  describe('the list', () => {
    it('searches title, SKU and barcode, filters and sorts', async () => {
      const dress = await product('robe', 'فستان صيفي');
      const skirt = await product('jupe', 'تنورة');
      const coat = await product('manteau', 'معطف شتوي');
      await price(dress, MID, 'DR-001');
      await price(skirt, CHEAP);
      await price(coat, DEAR);
      await ctx.prisma.productVariant.update({ where: { id: coat.variants[0].id }, data: { barcode: '6131234567890' } });
      await ctx.app.get(InventoryService).adjust({ variantId: dress.variants[0].id, delta: STOCK, reason: 'received', actorId: null });

      expect(ids(await list({ q: 'فستان' }))).toEqual([dress.id]);
      expect(ids(await list({ q: 'dr-00' }))).toEqual([dress.id]);
      expect(ids(await list({ q: '6131234567890' }))).toEqual([coat.id]);
      expect(ids(await list({ stock: 'in' }))).toEqual([dress.id]);
      expect(ids(await list({ stock: 'out', sort: 'price', order: 'asc' }))).toEqual([skirt.id, coat.id]);
      expect(ids(await list({ priceMin: '2000', priceMax: '5000' }))).toEqual([dress.id]);
      expect(ids(await list({ sort: 'price', order: 'desc' }))).toEqual([coat.id, dress.id, skirt.id]);

      const firstPage = await list({ sort: 'price', order: 'asc', pageSize: PAGE_SIZE });
      expect(firstPage).toMatchObject({ total: PRODUCTS_IN_LIST, page: 1, pageSize: PAGE_SIZE });
      expect(ids(firstPage)).toEqual([skirt.id, dress.id]);
      expect(firstPage.items[1]).toMatchObject({ title: 'فستان صيفي', priceMin: MID, priceMax: MID, available: STOCK, variantCount: 1, status: 'draft' });
    });

    it('filters by status, category (with its sub-categories), type, brand and tag', async () => {
      const dress = await product('robe');
      const shirt = await product('chemise');
      await product('autre');
      const clothes = await ctx.prisma.category.create({ data: { path: '', translations: { create: { locale: 'ar', name: 'ملابس', slug: 'vetements' } } } });
      await ctx.prisma.category.update({ where: { id: clothes.id }, data: { path: `/${clothes.id}` } });
      const men = await ctx.prisma.category.create({
        data: { parentId: clothes.id, path: '', translations: { create: { locale: 'ar', name: 'رجال', slug: 'homme' } } },
      });
      await ctx.prisma.category.update({ where: { id: men.id }, data: { path: `/${clothes.id}/${men.id}` } });
      await http()
        .patch(`/api/products/${dress.id}`)
        .set('Authorization', writer)
        .send({ categories: [{ id: clothes.id, isPrimary: true }], typeName: 'Robe', brand: 'Nuvora', tags: ['été'] })
        .expect(HttpStatus.OK);
      await http().patch(`/api/products/${shirt.id}`).set('Authorization', writer).send({ categories: [{ id: men.id, isPrimary: true }] }).expect(HttpStatus.OK);
      await ctx.prisma.product.update({ where: { id: shirt.id }, data: { status: 'archived' } });

      expect(ids(await list({ categoryId: clothes.id, sort: 'created', order: 'asc' }))).toEqual([dress.id, shirt.id]);
      expect(ids(await list({ status: 'archived' }))).toEqual([shirt.id]);
      expect(ids(await list({ typeName: 'Robe' }))).toEqual([dress.id]);
      expect(ids(await list({ brand: 'Nuvora' }))).toEqual([dress.id]);
      expect(ids(await list({ tag: 'été' }))).toEqual([dress.id]);
    });
  });

  it('checks the permission of each action', async () => {
    const reader = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'marketing_manager', email: 'reader@nuvora.test' })));
    const created = await product('robe');
    await http().get('/api/products').set('Authorization', reader).expect(HttpStatus.OK);
    await http().get(`/api/products/${created.id}`).set('Authorization', reader).expect(HttpStatus.OK);
    await create({ translations: { ar: { title: 'x', slug: 'x' } } }, reader).expect(HttpStatus.FORBIDDEN);
    await http().patch(`/api/products/${created.id}`).set('Authorization', reader).send({ brand: 'x' }).expect(HttpStatus.FORBIDDEN);
    // products.write without products.publish / products.delete.
    await http().post(`/api/products/${created.id}/publish`).set('Authorization', writer).expect(HttpStatus.FORBIDDEN);
    await http().delete(`/api/products/${created.id}`).set('Authorization', writer).expect(HttpStatus.FORBIDDEN);
    await http().post('/api/products/bulk/delete').set('Authorization', writer).send({ ids: [created.id] }).expect(HttpStatus.FORBIDDEN);
  });
});
