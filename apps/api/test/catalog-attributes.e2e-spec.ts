import { HttpStatus } from '@nestjs/common';
import type { AttributeDefinitionView } from '@nuvora/contracts';
import request from 'supertest';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

/** Attribute definitions: the reusable specifications and filters products are described with. */
describe('Catalogue attributes (e2e)', () => {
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

  const create = (body: Record<string, unknown>) => http().post('/api/attributes').set('Authorization', writer).send(body);

  const material = async (): Promise<AttributeDefinitionView> =>
    (
      await create({
        code: 'material',
        kind: 'select',
        filterable: true,
        labelAr: 'الخامة',
        labelFr: 'Matière',
        options: [
          { code: 'cotton', labelAr: 'قطن' },
          { code: 'linen', labelAr: 'كتان', labelEn: 'Linen' },
        ],
      }).expect(HttpStatus.CREATED)
    ).body as AttributeDefinitionView;

  it('creates a definition with its options and lists it', async () => {
    const created = await material();
    expect(created).toMatchObject({
      code: 'material',
      kind: 'select',
      filterable: true,
      labelAr: 'الخامة',
      labelFr: 'Matière',
      labelEn: null,
      options: [{ code: 'cotton', labelAr: 'قطن' }, { code: 'linen', labelEn: 'Linen' }],
    });
    const listed = await http().get('/api/attributes').set('Authorization', writer).expect(HttpStatus.OK);
    expect(listed.body).toMatchObject([{ id: created.id, options: [{ code: 'cotton' }, { code: 'linen' }] }]);
  });

  it('validates code, kind and the Arabic label; codes are unique', async () => {
    await create({ code: 'Screen-Size', kind: 'number', labelAr: 'الشاشة' }).expect(HttpStatus.BAD_REQUEST);
    await create({ code: 'screen_size', kind: 'colour', labelAr: 'الشاشة' }).expect(HttpStatus.BAD_REQUEST);
    await create({ code: 'screen_size', kind: 'number', labelFr: 'Écran' }).expect(HttpStatus.BAD_REQUEST);
    await create({ code: 'screen_size', kind: 'number', unit: 'in', labelAr: 'الشاشة' }).expect(HttpStatus.CREATED);
    const taken = await create({ code: 'screen_size', kind: 'text', labelAr: 'أخرى' }).expect(HttpStatus.CONFLICT);
    expect(taken.body.code).toBe('code_taken');
  });

  it('accepts options only on select kinds', async () => {
    await create({ code: 'warranty', kind: 'text', labelAr: 'الضمان', options: [{ code: 'one', labelAr: 'واحد' }] }).expect(HttpStatus.BAD_REQUEST);
    const warranty = (await create({ code: 'warranty', kind: 'text', labelAr: 'الضمان' }).expect(HttpStatus.CREATED)).body as AttributeDefinitionView;
    await http()
      .post(`/api/attributes/${warranty.id}/options`)
      .set('Authorization', writer)
      .send({ code: 'one', labelAr: 'واحد' })
      .expect(HttpStatus.BAD_REQUEST);
  });

  it('edits labels and flags but never the code or kind', async () => {
    const created = await material();
    const updated = await http()
      .patch(`/api/attributes/${created.id}`)
      .set('Authorization', writer)
      .send({ labelEn: 'Material', filterable: false, isActive: false })
      .expect(HttpStatus.OK);
    expect(updated.body).toMatchObject({ labelEn: 'Material', filterable: false, isActive: false, code: 'material' });
    await http().patch(`/api/attributes/${created.id}`).set('Authorization', writer).send({ kind: 'text' }).expect(HttpStatus.BAD_REQUEST);
    await http().patch(`/api/attributes/${created.id}`).set('Authorization', writer).send({ code: 'fabric' }).expect(HttpStatus.BAD_REQUEST);
  });

  it('adds, edits and removes options; an option in use stays', async () => {
    const created = await material();
    const wool = await http()
      .post(`/api/attributes/${created.id}/options`)
      .set('Authorization', writer)
      .send({ code: 'wool', labelAr: 'صوف' })
      .expect(HttpStatus.CREATED);
    await http()
      .patch(`/api/attributes/${created.id}/options/${wool.body.id}`)
      .set('Authorization', writer)
      .send({ labelFr: 'Laine' })
      .expect(HttpStatus.OK);
    await http()
      .post(`/api/attributes/${created.id}/options`)
      .set('Authorization', writer)
      .send({ code: 'wool', labelAr: 'صوف' })
      .expect(HttpStatus.CONFLICT);

    const [cotton] = created.options;
    const product = await ctx.prisma.product.create({ data: {} });
    await ctx.prisma.productAttributeValue.create({
      data: { productId: product.id, attributeId: created.id, options: { create: { optionId: cotton.id } } },
    });
    const inUse = await http().delete(`/api/attributes/${created.id}/options/${cotton.id}`).set('Authorization', writer).expect(HttpStatus.CONFLICT);
    expect(inUse.body.code).toBe('option_in_use');
    await http().delete(`/api/attributes/${created.id}/options/${wool.body.id}`).set('Authorization', writer).expect(HttpStatus.NO_CONTENT);
  });

  it('deletes an unused definition and keeps one products use', async () => {
    const created = await material();
    const product = await ctx.prisma.product.create({ data: {} });
    await ctx.prisma.productAttributeValue.create({ data: { productId: product.id, attributeId: created.id } });
    const inUse = await http().delete(`/api/attributes/${created.id}`).set('Authorization', writer).expect(HttpStatus.CONFLICT);
    expect(inUse.body.code).toBe('attribute_in_use');

    const unused = (await create({ code: 'fit', kind: 'text', labelAr: 'القصة' }).expect(HttpStatus.CREATED)).body as AttributeDefinitionView;
    await http().delete(`/api/attributes/${unused.id}`).set('Authorization', writer).expect(HttpStatus.NO_CONTENT);
  });

  it('needs products.read to look and products.write to change', async () => {
    const reader = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'marketing_manager', email: 'reader@nuvora.test' })));
    await http().get('/api/attributes').set('Authorization', reader).expect(HttpStatus.OK);
    await http().post('/api/attributes').set('Authorization', reader).send({ code: 'fit', kind: 'text', labelAr: 'القصة' }).expect(HttpStatus.FORBIDDEN);
  });
});
