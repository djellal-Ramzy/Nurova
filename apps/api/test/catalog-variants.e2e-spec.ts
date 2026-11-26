import { HttpStatus } from '@nestjs/common';
import type { AdminProduct, AdminVariant } from '@nuvora/contracts';
import request from 'supertest';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

const PRICE = '2500.00';
const SIZES = ['S', 'M', 'L'];
const COLOURS = ['red', 'blue', 'green', 'black'];
const FULL_MATRIX = SIZES.length * COLOURS.length;
const STARTING_STOCK = 6;
const COUNTED_STOCK = 2;

type Row = Record<string, unknown> & { combination: string[] };

const sizeOption = (values = SIZES) => ({
  name: 'Size',
  nameAr: 'المقاس',
  values: values.map((value) => ({ ref: `size-${value}`, value })),
});

const colourOption = (values = COLOURS) => ({
  name: 'Colour',
  nameAr: 'اللون',
  values: values.map((value) => ({ ref: `colour-${value}`, value })),
});

const row = (combination: string[], extra: Record<string, unknown> = {}): Row => ({
  combination,
  sku: `SKU-${combination.join('-') || 'DEFAULT'}`,
  price: PRICE,
  ...extra,
});

/** Options and the variant matrix, saved in one atomic call that keeps variant identities. */
describe('Catalogue variant matrix (e2e)', () => {
  let ctx: TestContext;
  let manager: string;
  let editor: string;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    // inventory_manager holds products.write and inventory.adjust; the editor role below lacks inventory.adjust.
    manager = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'inventory_manager', email: 'stock@nuvora.test' })));
    const writerRole = await ctx.prisma.role.create({
      data: {
        key: 'catalogue_editor',
        name: 'Catalogue editor',
        permissions: { create: [{ permission: { connect: { key: 'products.read' } } }, { permission: { connect: { key: 'products.write' } } }] },
      },
    });
    const editorUser = await createUser(ctx.prisma, { roleKey: 'inventory_manager', email: 'editor@nuvora.test' });
    await ctx.prisma.user.update({ where: { id: editorUser.id }, data: { roleId: writerRole.id } });
    editor = bearer(await login(ctx.app, editorUser));
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const product = async (): Promise<AdminProduct> =>
    (await http().post('/api/products').set('Authorization', manager).send({ translations: { ar: { title: 'قميص', slug: 'chemise' } } }).expect(HttpStatus.CREATED))
      .body as AdminProduct;

  const save = (id: string, body: { options: unknown[]; variants: Row[] }, authorization = manager) =>
    http().put(`/api/products/${id}/variants`).set('Authorization', authorization).send(body);

  const bySku = (item: AdminProduct): Map<string, AdminVariant> => new Map(item.variants.map((variant) => [variant.sku, variant]));

  /** Every combination of sizes × colours, as value refs. */
  const fullMatrix = (): Row[] => SIZES.flatMap((size) => COLOURS.map((colour) => row([`size-${size}`, `colour-${colour}`])));

  it('creates one variant per ticked combination', async () => {
    const shirt = await product();
    const saved = await save(shirt.id, { options: [sizeOption(), colourOption()], variants: fullMatrix() }).expect(HttpStatus.OK);
    const body = saved.body as AdminProduct;
    expect(body.hasVariants).toBe(true);
    expect(body.variants).toHaveLength(FULL_MATRIX);
    expect(body.options.map((option) => option.values.length)).toEqual([SIZES.length, COLOURS.length]);
    expect(bySku(body).get('SKU-size-M-colour-blue')).toMatchObject({ title: 'M / blue', price: PRICE, optionValueIds: expect.any(Array) });

    const unticked = fullMatrix().filter((entry) => entry.sku !== 'SKU-size-L-colour-black');
    const fewer = await save(shirt.id, { options: [sizeOption(), colourOption()], variants: unticked }).expect(HttpStatus.OK);
    expect(fewer.body.variants).toHaveLength(FULL_MATRIX - 1);
  });

  it('the hidden default variant becomes the first combination, keeping its id', async () => {
    const shirt = await product();
    const defaultId = shirt.variants[0].id;
    const saved = await save(shirt.id, {
      options: [sizeOption(['S', 'M'])],
      variants: [row(['size-S'], { id: defaultId }), row(['size-M'])],
    }).expect(HttpStatus.OK);
    expect(bySku(saved.body as AdminProduct).get('SKU-size-S')?.id).toBe(defaultId);
  });

  it('adding an option keeps every existing variant: id, SKU and stock', async () => {
    const shirt = await product();
    const first = (await save(shirt.id, { options: [sizeOption(['S', 'M'])], variants: [row(['size-S']), row(['size-M'])] }).expect(HttpStatus.OK))
      .body as AdminProduct;
    const small = bySku(first).get('SKU-size-S');
    if (!small) throw new Error('missing variant');
    await ctx.app.get(InventoryService).adjust({ variantId: small.id, delta: STARTING_STOCK, reason: 'received', actorId: null });

    const sizeWithIds = { ...sizeOption(['S', 'M']), id: first.options[0].id, values: first.options[0].values.map((value) => ({ id: value.id, ref: value.id, value: value.value })) };
    const [sId, mId] = first.options[0].values.map((value) => value.id);
    const withColour = await save(shirt.id, {
      options: [sizeWithIds, colourOption(['red', 'blue'])],
      variants: [
        row([sId, 'colour-red'], { id: small.id, sku: 'SKU-size-S' }),
        row([mId, 'colour-red'], { id: bySku(first).get('SKU-size-M')?.id, sku: 'SKU-size-M' }),
        row([sId, 'colour-blue'], { sku: 'SKU-S-BLUE' }),
      ],
    }).expect(HttpStatus.OK);
    const kept = bySku(withColour.body as AdminProduct).get('SKU-size-S');
    expect(kept).toMatchObject({ id: small.id, title: 'S / red', inventory: { onHand: STARTING_STOCK } });
    expect(withColour.body.variants).toHaveLength(SIZES.length);
  });

  it('removing an option is refused while a dropped variant still has stock', async () => {
    const shirt = await product();
    const first = (await save(shirt.id, { options: [sizeOption(['S']), colourOption(['red', 'blue'])], variants: [row(['size-S', 'colour-red']), row(['size-S', 'colour-blue'])] }).expect(
      HttpStatus.OK,
    )).body as AdminProduct;
    const red = bySku(first).get('SKU-size-S-colour-red');
    const blue = bySku(first).get('SKU-size-S-colour-blue');
    if (!red || !blue) throw new Error('missing variant');
    await ctx.app.get(InventoryService).adjust({ variantId: blue.id, delta: STARTING_STOCK, reason: 'received', actorId: null });

    const sizeKept = { ...sizeOption(['S']), id: first.options[0].id, values: [{ id: first.options[0].values[0].id, ref: 'size-S', value: 'S' }] };
    const merged = { options: [sizeKept], variants: [row(['size-S'], { id: red.id, sku: red.sku })] };
    const refused = await save(shirt.id, merged).expect(HttpStatus.CONFLICT);
    expect(refused.body).toMatchObject({ code: 'dropped_variant_has_stock', skus: [blue.sku] });

    await ctx.app.get(InventoryService).adjust({ variantId: blue.id, setTo: 0, reason: 'correction', actorId: null });
    const done = await save(shirt.id, merged).expect(HttpStatus.OK);
    expect(done.body.variants).toMatchObject([{ id: red.id, title: 'S' }]);
    // It had stock movements: kept as a soft-deleted row, its SKU freed.
    const dropped = await ctx.prisma.productVariant.findUniqueOrThrow({ where: { id: blue.id } });
    expect(dropped.deletedAt).not.toBeNull();
    expect(dropped.sku).not.toBe(blue.sku);
  });

  it('a variant with no history is deleted outright', async () => {
    const shirt = await product();
    await save(shirt.id, { options: [sizeOption(['S', 'M'])], variants: [row(['size-S']), row(['size-M'])] }).expect(HttpStatus.OK);
    await save(shirt.id, { options: [sizeOption(['S'])], variants: [row(['size-S'])] }).expect(HttpStatus.OK);
    expect(await ctx.prisma.productVariant.count({ where: { productId: shirt.id } })).toBe(1);
  });

  it('refuses duplicate SKUs and duplicate combinations with 409, changing nothing', async () => {
    const shirt = await product();
    const twice = await save(shirt.id, { options: [sizeOption(['S', 'M'])], variants: [row(['size-S']), row(['size-M'], { sku: 'SKU-size-S' })] }).expect(HttpStatus.CONFLICT);
    expect(twice.body.code).toBe('sku_taken');
    const sameCombination = await save(shirt.id, { options: [sizeOption(['S'])], variants: [row(['size-S']), row(['size-S'], { sku: 'OTHER' })] }).expect(HttpStatus.CONFLICT);
    expect(sameCombination.body.code).toBe('duplicate_combination');
    expect(await ctx.prisma.productOption.count({ where: { productId: shirt.id } })).toBe(0);
  });

  it('refuses a SKU another product uses', async () => {
    const shirt = await product();
    const second = (await http().post('/api/products').set('Authorization', manager).send({ translations: { ar: { title: 'سروال', slug: 'pantalon' } } }).expect(HttpStatus.CREATED))
      .body as AdminProduct;
    await save(shirt.id, { options: [], variants: [row([], { id: shirt.variants[0].id, sku: 'TAKEN-1' })] }).expect(HttpStatus.OK);
    const taken = await save(second.id, { options: [], variants: [row([], { id: second.variants[0].id, sku: 'TAKEN-1' })] }).expect(HttpStatus.CONFLICT);
    expect(taken.body.code).toBe('sku_taken');
  });

  it('validates combinations against the options', async () => {
    const shirt = await product();
    const options = [sizeOption(['S']), colourOption(['red'])];
    await save(shirt.id, { options, variants: [row(['size-S'])] }).expect(HttpStatus.BAD_REQUEST);
    await save(shirt.id, { options, variants: [row(['size-S', 'size-S'])] }).expect(HttpStatus.BAD_REQUEST);
    await save(shirt.id, { options, variants: [row(['size-S', 'colour-pink'])] }).expect(HttpStatus.BAD_REQUEST);
    await save(shirt.id, { options: [], variants: [row([]), row([], { sku: 'TWO' })] }).expect(HttpStatus.BAD_REQUEST);
  });

  it('stock in the matrix needs inventory.adjust and becomes movements', async () => {
    const shirt = await product();
    const small = { options: [sizeOption(['S'])], variants: [row(['size-S'], { stock: STARTING_STOCK })] };
    await save(shirt.id, small, editor).expect(HttpStatus.FORBIDDEN);
    await save(shirt.id, { options: [sizeOption(['S'])], variants: [row(['size-S'])] }, editor).expect(HttpStatus.OK);

    // M is new: its stock is received. S already exists: its stock is a count.
    const sizes = sizeOption(['S', 'M']);
    const created = (await save(shirt.id, {
      options: [sizes],
      variants: [row(['size-S'], { stock: COUNTED_STOCK }), row(['size-M'], { stock: STARTING_STOCK })],
    }).expect(HttpStatus.OK)).body as AdminProduct;
    const medium = bySku(created).get('SKU-size-M');
    const smallVariant = bySku(created).get('SKU-size-S');
    if (!medium || !smallVariant) throw new Error('missing variant');
    expect(medium.inventory.onHand).toBe(STARTING_STOCK);

    await save(shirt.id, {
      options: [sizes],
      variants: [row(['size-S']), row(['size-M'], { id: medium.id, stock: COUNTED_STOCK })],
    }).expect(HttpStatus.OK);
    const reasons = async (variantId: string) =>
      ctx.prisma.stockMovement.findMany({ where: { variantId }, orderBy: { id: 'asc' }, select: { delta: true, reason: true } });
    expect(await reasons(medium.id)).toEqual([
      { delta: STARTING_STOCK, reason: 'received' },
      { delta: COUNTED_STOCK - STARTING_STOCK, reason: 'correction' },
    ]);
    expect(await reasons(smallVariant.id)).toEqual([{ delta: COUNTED_STOCK, reason: 'correction' }]);
  });

  it('PATCH /api/variants/:id edits one variant', async () => {
    const shirt = await product();
    const variantId = shirt.variants[0].id;
    const patched = await http()
      .patch(`/api/variants/${variantId}`)
      .set('Authorization', manager)
      .send({ price: PRICE, compareAtPrice: '3000.00', isActive: true, barcode: '6130000000017' })
      .expect(HttpStatus.OK);
    expect(patched.body).toMatchObject({ id: variantId, price: PRICE, compareAtPrice: '3000.00', isActive: true, barcode: '6130000000017' });
    await http().patch(`/api/variants/${variantId}`).set('Authorization', manager).send({ price: '-1' }).expect(HttpStatus.BAD_REQUEST);
    await http().patch(`/api/variants/${variantId}`).set('Authorization', manager).send({ stock: 1 }).expect(HttpStatus.BAD_REQUEST);
  });
});
