import { HttpStatus } from '@nestjs/common';
import type { CategoryAttributeView, CategoryNode } from '@nuvora/contracts';
import request from 'supertest';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

const SECOND = 1;
const FIRST = 0;

/** The category tree of the back office: products.read to look, products.write to change. */
describe('Catalogue categories (e2e)', () => {
  let ctx: TestContext;
  let writer: string;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    writer = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'inventory_manager', email: 'writer@nuvora.test' })));
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const create = (body: Record<string, unknown>) => http().post('/api/categories').set('Authorization', writer).send(body);

  const category = async (slug: string, extra: Record<string, unknown> = {}): Promise<CategoryNode> =>
    (await create({ translations: { ar: { name: `فئة ${slug}`, slug } }, ...extra }).expect(HttpStatus.CREATED)).body as CategoryNode;

  const tree = async (): Promise<CategoryNode[]> =>
    (await http().get('/api/categories').set('Authorization', writer).expect(HttpStatus.OK)).body as CategoryNode[];

  const attribute = async (code: string) =>
    (await http().post('/api/attributes').set('Authorization', writer).send({ code, kind: 'text', labelAr: code }).expect(HttpStatus.CREATED))
      .body as { id: string };

  it('returns the tree ordered by position, children nested', async () => {
    const clothes = await category('vetements', { position: SECOND });
    const shoes = await category('chaussures', { position: FIRST });
    const men = await category('homme', { parentId: clothes.id });

    const roots = await tree();
    expect(roots.map((node) => node.id)).toEqual([shoes.id, clothes.id]);
    expect(roots[SECOND].children.map((node) => node.id)).toEqual([men.id]);
    expect(roots[SECOND].children[FIRST]).toMatchObject({ parentId: clothes.id, path: `/${clothes.id}/${men.id}` });
  });

  it('requires the Arabic name and a Latin slug; French and English are optional', async () => {
    await create({ translations: { fr: { name: 'Robes', slug: 'robes' } } }).expect(HttpStatus.BAD_REQUEST);
    await create({ translations: { ar: { name: 'فساتين', slug: 'فساتين' } } }).expect(HttpStatus.BAD_REQUEST);
    await create({ translations: { ar: { name: 'فساتين', slug: 'Robes' } } }).expect(HttpStatus.BAD_REQUEST);

    const dresses = await category('robes', { translations: { ar: { name: 'فساتين', slug: 'robes' }, en: { name: 'Dresses', slug: 'dresses' } } });
    expect(dresses.translations).toMatchObject({ ar: { name: 'فساتين', slug: 'robes' }, en: { name: 'Dresses', slug: 'dresses' } });
    expect(dresses.translations.fr).toBeUndefined();
  });

  it('keeps slugs unique per locale only', async () => {
    await category('robes');
    const taken = await create({ translations: { ar: { name: 'أخرى', slug: 'robes' } } }).expect(HttpStatus.CONFLICT);
    expect(taken.body.code).toBe('slug_taken');
    // The same slug in another language belongs to that language.
    await create({ translations: { ar: { name: 'أخرى', slug: 'autre' }, fr: { name: 'Robes', slug: 'robes' } } }).expect(HttpStatus.CREATED);
  });

  it('updates translations per locale and removes an optional one with null', async () => {
    const dresses = await category('robes', { translations: { ar: { name: 'فساتين', slug: 'robes' }, fr: { name: 'Robes', slug: 'robes-fr' } } });
    const updated = await http()
      .patch(`/api/categories/${dresses.id}`)
      .set('Authorization', writer)
      .send({ translations: { ar: { name: 'فساتين صيفية', slug: 'robes' }, fr: null, en: { name: 'Dresses', slug: 'dresses' } }, isActive: false })
      .expect(HttpStatus.OK);
    expect(updated.body).toMatchObject({ isActive: false, translations: { ar: { name: 'فساتين صيفية' }, en: { slug: 'dresses' } } });
    expect(updated.body.translations.fr).toBeUndefined();

    await http().patch(`/api/categories/${dresses.id}`).set('Authorization', writer).send({ translations: { ar: null } }).expect(HttpStatus.BAD_REQUEST);
  });

  it('moves a subtree and recomputes every path in it', async () => {
    const clothes = await category('vetements');
    const men = await category('homme', { parentId: clothes.id });
    const shirts = await category('chemises', { parentId: men.id });
    const sale = await category('soldes');

    await http().post(`/api/categories/${men.id}/move`).set('Authorization', writer).send({ parentId: sale.id }).expect(HttpStatus.OK);
    const moved = await ctx.prisma.category.findUniqueOrThrow({ where: { id: shirts.id } });
    expect(moved.path).toBe(`/${sale.id}/${men.id}/${shirts.id}`);

    await http().post(`/api/categories/${men.id}/move`).set('Authorization', writer).send({ parentId: null }).expect(HttpStatus.OK);
    expect((await ctx.prisma.category.findUniqueOrThrow({ where: { id: shirts.id } })).path).toBe(`/${men.id}/${shirts.id}`);
  });

  it('refuses to move a category under itself or its own descendant', async () => {
    const clothes = await category('vetements');
    const men = await category('homme', { parentId: clothes.id });
    const self = await http().post(`/api/categories/${clothes.id}/move`).set('Authorization', writer).send({ parentId: clothes.id }).expect(HttpStatus.CONFLICT);
    expect(self.body.code).toBe('category_cycle');
    await http().post(`/api/categories/${clothes.id}/move`).set('Authorization', writer).send({ parentId: men.id }).expect(HttpStatus.CONFLICT);
  });

  it('refuses to delete a category with children or products unless forced, which re-parents', async () => {
    const clothes = await category('vetements');
    const men = await category('homme', { parentId: clothes.id });
    const shirts = await category('chemises', { parentId: men.id });
    const product = await ctx.prisma.product.create({ data: { categories: { create: { categoryId: men.id } } } });

    const refused = await http().delete(`/api/categories/${men.id}`).set('Authorization', writer).expect(HttpStatus.CONFLICT);
    expect(refused.body.code).toBe('category_not_empty');

    await http().delete(`/api/categories/${men.id}`).query({ force: true }).set('Authorization', writer).expect(HttpStatus.NO_CONTENT);
    const child = await ctx.prisma.category.findUniqueOrThrow({ where: { id: shirts.id } });
    expect(child).toMatchObject({ parentId: clothes.id, path: `/${clothes.id}/${shirts.id}` });
    expect(await ctx.prisma.productCategory.count({ where: { productId: product.id } })).toBe(0);
    expect(await ctx.prisma.product.count({ where: { id: product.id } })).toBe(1);
  });

  it('offers its own attributes and those of its ancestors', async () => {
    const clothes = await category('vetements');
    const men = await category('homme', { parentId: clothes.id });
    const material = await attribute('material');
    const fit = await attribute('fit');

    await http()
      .put(`/api/categories/${clothes.id}/attributes`)
      .set('Authorization', writer)
      .send({ items: [{ attributeId: material.id, isRequired: true, position: FIRST }] })
      .expect(HttpStatus.OK);
    await http()
      .put(`/api/categories/${men.id}/attributes`)
      .set('Authorization', writer)
      .send({ items: [{ attributeId: fit.id, isRequired: false, position: FIRST }] })
      .expect(HttpStatus.OK);

    const offered = (await http().get(`/api/categories/${men.id}/attributes`).set('Authorization', writer).expect(HttpStatus.OK))
      .body as CategoryAttributeView[];
    expect(offered).toMatchObject([
      { attribute: { code: 'material' }, isRequired: true, inheritedFrom: clothes.id },
      { attribute: { code: 'fit' }, isRequired: false, inheritedFrom: null },
    ]);
  });

  it('needs products.read to look and products.write to change', async () => {
    const reader = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'marketing_manager', email: 'reader@nuvora.test' })));
    const clothes = await category('vetements');
    await http().get('/api/categories').set('Authorization', reader).expect(HttpStatus.OK);
    await http()
      .post('/api/categories')
      .set('Authorization', reader)
      .send({ translations: { ar: { name: 'أحذية', slug: 'chaussures' } } })
      .expect(HttpStatus.FORBIDDEN);
    await http().delete(`/api/categories/${clothes.id}`).set('Authorization', reader).expect(HttpStatus.FORBIDDEN);
  });
});
