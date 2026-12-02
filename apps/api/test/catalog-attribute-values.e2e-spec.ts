import { HttpStatus } from '@nestjs/common';
import type { AdminProduct, AttributeDefinitionView } from '@nuvora/contracts';
import request from 'supertest';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

const SCREEN_INCHES = 6.5;

/** A product's specifications: values checked against their attribute definitions. */
describe('Catalogue product attribute values (e2e)', () => {
  let ctx: TestContext;
  let writer: string;
  let product: AdminProduct;
  let category: { id: string };
  const attributes = new Map<string, AttributeDefinitionView>();
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    attributes.clear();
    writer = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'inventory_manager', email: 'writer@nuvora.test' })));
    const definitions = [
      { code: 'material', kind: 'select', labelAr: 'الخامة', options: [{ code: 'cotton', labelAr: 'قطن' }, { code: 'linen', labelAr: 'كتان' }] },
      { code: 'features', kind: 'multiselect', labelAr: 'المزايا', options: [{ code: 'waterproof', labelAr: 'مقاوم للماء' }, { code: 'light', labelAr: 'خفيف' }] },
      { code: 'screen', kind: 'number', unit: 'in', labelAr: 'الشاشة' },
      { code: 'washable', kind: 'boolean', labelAr: 'قابل للغسل' },
      { code: 'care', kind: 'text', labelAr: 'العناية' },
    ];
    await definitions.reduce<Promise<void>>(async (previous, definition) => {
      await previous;
      const created = await http().post('/api/attributes').set('Authorization', writer).send(definition).expect(HttpStatus.CREATED);
      attributes.set(definition.code, created.body as AttributeDefinitionView);
    }, Promise.resolve());
    category = (
      await http().post('/api/categories').set('Authorization', writer).send({ translations: { ar: { name: 'ملابس', slug: 'vetements' } } }).expect(HttpStatus.CREATED)
    ).body as { id: string };
    await http()
      .put(`/api/categories/${category.id}/attributes`)
      .set('Authorization', writer)
      .send({ items: [...attributes.values()].map((attribute, position) => ({ attributeId: attribute.id, isRequired: false, position })) })
      .expect(HttpStatus.OK);
    product = (await http().post('/api/products').set('Authorization', writer).send({ translations: { ar: { title: 'قميص', slug: 'chemise' } } }).expect(HttpStatus.CREATED))
      .body as AdminProduct;
    await http().patch(`/api/products/${product.id}`).set('Authorization', writer).send({ categories: [{ id: category.id, isPrimary: true }] }).expect(HttpStatus.OK);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const attribute = (code: string): AttributeDefinitionView => {
    const found = attributes.get(code);
    if (!found) throw new Error(`no attribute ${code}`);
    return found;
  };

  const put = (values: unknown[]) => http().put(`/api/products/${product.id}/attributes`).set('Authorization', writer).send({ values });

  it('stores one value per kind and returns them with the product', async () => {
    const [cotton] = attribute('material').options;
    const features = attribute('features').options.map((option) => option.id);
    const saved = await put([
      { attributeId: attribute('material').id, optionIds: [cotton.id] },
      { attributeId: attribute('features').id, optionIds: features },
      { attributeId: attribute('screen').id, number: SCREEN_INCHES },
      { attributeId: attribute('washable').id, boolean: true },
      { attributeId: attribute('care').id, textAr: 'غسيل بارد', textFr: 'Lavage à froid' },
    ]).expect(HttpStatus.OK);
    const byCode = new Map((saved.body as AdminProduct).attributeValues.map((value) => [value.code, value]));
    expect(byCode.get('material')).toMatchObject({ kind: 'select', optionIds: [cotton.id] });
    expect(byCode.get('features')?.optionIds.toSorted()).toEqual(features.toSorted());
    expect(byCode.get('screen')).toMatchObject({ number: '6.5', textAr: null, boolean: null });
    expect(byCode.get('washable')).toMatchObject({ boolean: true });
    expect(byCode.get('care')).toMatchObject({ textAr: 'غسيل بارد', textFr: 'Lavage à froid', textEn: null });

    // PUT replaces: what is left out is removed.
    const replaced = await put([{ attributeId: attribute('washable').id, boolean: false }]).expect(HttpStatus.OK);
    expect(replaced.body.attributeValues).toMatchObject([{ code: 'washable', boolean: false }]);
  });

  it('refuses a value of the wrong kind', async () => {
    const wrong = await put([{ attributeId: attribute('screen').id, textAr: 'كبيرة' }]).expect(HttpStatus.BAD_REQUEST);
    expect(wrong.body.code).toBe('wrong_kind');
    await put([{ attributeId: attribute('washable').id, number: 1 }]).expect(HttpStatus.BAD_REQUEST);
    await put([{ attributeId: attribute('care').id, textFr: 'Sans arabe' }]).expect(HttpStatus.BAD_REQUEST);
    await put([{ attributeId: attribute('material').id, optionIds: attribute('material').options.map((option) => option.id) }]).expect(HttpStatus.BAD_REQUEST);
  });

  it('refuses an option of another attribute', async () => {
    const [waterproof] = attribute('features').options;
    const refused = await put([{ attributeId: attribute('material').id, optionIds: [waterproof.id] }]).expect(HttpStatus.BAD_REQUEST);
    expect(refused.body.code).toBe('unknown_option');
  });

  it('refuses an attribute none of the product categories offers', async () => {
    const other = await http().post('/api/attributes').set('Authorization', writer).send({ code: 'voltage', kind: 'number', labelAr: 'الجهد' }).expect(HttpStatus.CREATED);
    const refused = await put([{ attributeId: other.body.id, number: 1 }]).expect(HttpStatus.BAD_REQUEST);
    expect(refused.body.code).toBe('attribute_not_offered');
  });

  it('removing the category drops the values it made applicable', async () => {
    await put([{ attributeId: attribute('washable').id, boolean: true }]).expect(HttpStatus.OK);
    const updated = await http().patch(`/api/products/${product.id}`).set('Authorization', writer).send({ categories: [] }).expect(HttpStatus.OK);
    expect(updated.body.attributeValues).toEqual([]);
  });
});
