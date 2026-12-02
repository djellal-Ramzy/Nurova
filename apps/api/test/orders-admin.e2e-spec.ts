import { HttpStatus } from '@nestjs/common';
import type { AdminOrderDetail, AdminOrderListPage } from '@nuvora/contracts';
import request from 'supertest';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import { OrderCreationService, type CreationContext, type PlacedOrder } from '../src/modules/orders/order-creation.service.js';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

/** Made-up codes (not official) used only here. */
const WILAYA_A = 85;
const WILAYA_B = 84;
const COMMUNE_A = 8501;
const COMMUNE_A2 = 8502;
const COMMUNE_B = 8401;
const STOCK_SHIRT = 5;
const STOCK_CAP = 2;
const ONE_SECOND_MS = 1000;
const TWO = 2;
const THREE = 3;
const MONEY_DECIMALS = 2;
const PHONE_SUFFIX_DIGITS = 4;
const GUEST: CreationContext = { actor: { type: 'customer', customerAccountId: null }, ipAddress: '41.200.10.14', userAgent: 'test-agent' };
const SHIRT_PRICE = '2500.00';
const CAP_PRICE = '900.00';
const HOME_FEE = '600.00';

/** Back-office orders API: list, detail, transitions, edits, export (task D1). */
describe('Orders back office (e2e)', () => {
  let ctx: TestContext;
  let shirtId: string;
  let capId: string;
  let providerId: string;
  let manager: string;
  let viewer: string;
  let phoneSequence = 0;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.wilaya.upsert({ where: { id: WILAYA_A }, update: {}, create: { id: WILAYA_A, code: String(WILAYA_A), nameFr: 'Admin A', nameAr: 'أ' } });
    await ctx.prisma.wilaya.upsert({ where: { id: WILAYA_B }, update: {}, create: { id: WILAYA_B, code: String(WILAYA_B), nameFr: 'Admin B', nameAr: 'ب' } });
    await ctx.prisma.commune.upsert({ where: { id: COMMUNE_A }, update: {}, create: { id: COMMUNE_A, wilayaId: WILAYA_A, nameFr: 'A centre', nameAr: 'مركز' } });
    await ctx.prisma.commune.upsert({ where: { id: COMMUNE_A2 }, update: {}, create: { id: COMMUNE_A2, wilayaId: WILAYA_A, nameFr: 'A nord', nameAr: 'شمال' } });
    await ctx.prisma.commune.upsert({ where: { id: COMMUNE_B }, update: {}, create: { id: COMMUNE_B, wilayaId: WILAYA_B, nameFr: 'B centre', nameAr: 'مركز' } });
    providerId = (await ctx.prisma.deliveryProvider.findUniqueOrThrow({ where: { code: 'yalidine' } })).id;
    const connectionId = (await ctx.prisma.deliveryProviderAccount.create({ data: { providerId, label: 'Yalidine (manual)', connectionMode: 'manual', status: 'connected', isDefault: true } })).id;
    await Promise.all(
      [WILAYA_A, WILAYA_B].map(async (wilayaId) => {
        await ctx.prisma.providerLocationMapping.create({
          data: { providerId, accountId: connectionId, wilayaId, communeId: null, externalCode: String(wilayaId), status: 'confirmed', matchMethod: 'manual', source: 'manual', isDeliverable: true, supportsHome: true, supportsStopDesk: true },
        });
        await ctx.prisma.shippingRate.create({ data: { providerId, accountId: connectionId, wilayaId, deliveryMode: 'home', customerFee: HOME_FEE, carrierCost: '450.00', source: 'manual' } });
      }),
    );
    const product = await ctx.prisma.product.create({
      data: {
        status: 'active',
        publishedAt: new Date(Date.now() - ONE_SECOND_MS),
        translations: { create: { locale: 'ar', title: 'قميص', slug: 'admin-shirt' } },
        variants: { create: [{ sku: 'SKU-admin-shirt', title: 'Shirt', price: SHIRT_PRICE }, { sku: 'SKU-admin-cap', title: 'Cap', price: CAP_PRICE }] },
      },
      include: { variants: { orderBy: { sku: 'desc' } } },
    });
    [shirtId, capId] = product.variants.map((variant) => variant.id);
    const inventory = ctx.app.get(InventoryService);
    await inventory.adjust({ variantId: shirtId, reason: 'received', delta: STOCK_SHIRT, actorId: null });
    await inventory.adjust({ variantId: capId, reason: 'received', delta: STOCK_CAP, actorId: null });
    manager = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'orders@nuvora.test' })));
    viewer = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'inventory_manager', email: 'stock@nuvora.test' })));
  });

  afterAll(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.commune.deleteMany({ where: { id: { in: [COMMUNE_A, COMMUNE_A2, COMMUNE_B] } } });
    await ctx.prisma.wilaya.deleteMany({ where: { id: { in: [WILAYA_A, WILAYA_B] } } });
    await ctx.app.close();
  });

  const place = async (options: { phone?: string; wilayaId?: number; name?: string; items?: { variantId: string; quantity: number }[] } = {}): Promise<PlacedOrder> => {
    phoneSequence += 1;
    const wilayaId = options.wilayaId ?? WILAYA_A;
    return ctx.app.get(OrderCreationService).create(
      {
        source: { type: 'items', items: options.items ?? [{ variantId: shirtId, quantity: 1 }] },
        locale: 'fr',
        customer: { fullName: options.name ?? 'Amina Benali', phone: options.phone ?? `0555 22 ${String(phoneSequence).padStart(PHONE_SUFFIX_DIGITS, '0')}` },
        destination: { wilayaId, communeId: wilayaId === WILAYA_A ? COMMUNE_A : COMMUNE_B, addressLine: 'Cité 300 logements, bloc C' },
        shipping: { deliveryMode: 'home' },
      },
      GUEST,
    );
  };

  const list = async (query: Record<string, string | number>, as = manager): Promise<AdminOrderListPage> =>
    (await http().get('/api/orders').query(query).set('Authorization', as).expect(HttpStatus.OK)).body as AdminOrderListPage;
  const numbersOf = (page: AdminOrderListPage): string[] => page.items.map((item) => item.orderNumber).toSorted();
  const detail = async (orderId: string, as = manager): Promise<AdminOrderDetail> => (await http().get(`/api/orders/${orderId}`).set('Authorization', as).expect(HttpStatus.OK)).body as AdminOrderDetail;
  const edit = (orderId: string, body: object) => http().patch(`/api/orders/${orderId}`).set('Authorization', manager).send(body);
  const reservedOf = async (variantId: string) => (await ctx.app.get(InventoryService).levels([variantId])).get(variantId)?.reserved ?? 0;
  const transition = (orderId: string, body: object, as = manager) => http().post(`/api/orders/${orderId}/transitions`).set('Authorization', as).send(body);

  describe('list', () => {
    it('filters combine (tab, wilaya, search)', async () => {
      const awaitingA = await place({ name: 'Karim Haddad' });
      const awaitingB = await place({ wilayaId: WILAYA_B, name: 'Karim Haddad' });
      const confirmedA = await place();
      await transition(confirmedA.orderId, { action: 'confirm', expectedVersion: (await detail(confirmedA.orderId)).version }).expect(HttpStatus.OK);

      expect(numbersOf(await list({}))).toHaveLength(THREE);
      expect(numbersOf(await list({ tab: 'to_confirm', wilayaId: WILAYA_A }))).toEqual([awaitingA.orderNumber]);
      expect(numbersOf(await list({ tab: 'confirmed', wilayaId: WILAYA_A }))).toEqual([confirmedA.orderNumber]);
      expect(numbersOf(await list({ q: 'karim' }))).toEqual([awaitingA.orderNumber, awaitingB.orderNumber].toSorted());
      expect(numbersOf(await list({ q: 'karim', wilayaId: WILAYA_B }))).toEqual([awaitingB.orderNumber]);
      expect(numbersOf(await list({ tab: 'confirmed', wilayaId: WILAYA_B }))).toEqual([]);
      expect(numbersOf(await list({ q: awaitingB.orderNumber }))).toEqual([awaitingB.orderNumber]);
    });

    it('phone search in any format', async () => {
      const wanted = await place({ phone: '0555 12 34 56' });
      await place({ phone: '0661 98 76 54' });

      const formats = ['0555123456', '+213555123456', '+213 555 12 34 56', '555-12-34-56', '0555 12 34 56', '12 34 56'];
      const results = await Promise.all(formats.map(async (q) => numbersOf(await list({ q }))));
      expect(results).toEqual(formats.map(() => [wanted.orderNumber]));
    });

    it('pages and the count agree; reading needs orders.read', async () => {
      await place();
      await place();
      await place();
      const page = await list({ pageSize: TWO, page: TWO });
      expect(page).toMatchObject({ total: THREE, page: TWO, pageSize: TWO });
      expect(page.items).toHaveLength(1);

      const marketing = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'marketing_manager', email: 'marketing@nuvora.test' })));
      await http().get('/api/orders').set('Authorization', marketing).expect(HttpStatus.FORBIDDEN);
    });
  });

  describe('detail and transitions', () => {
    it('detail: timeline, risk, allowedActions per role, editable', async () => {
      const placed = await place();
      const asManager = await detail(placed.orderId);
      expect(asManager).toMatchObject({ orderNumber: placed.orderNumber, status: 'awaiting_confirmation', editable: true, usesDefaultWeight: true });
      expect(asManager.allowedActions).toEqual(expect.arrayContaining(['confirm', 'cancel']));
      expect(asManager.timeline[0]).toMatchObject({ kind: 'status', field: 'status', to: 'awaiting_confirmation' });
      expect(asManager.risk.level).not.toBeNull();
      expect(asManager.items[0]).toMatchObject({ weightIsDefault: true, unitPrice: SHIRT_PRICE });

      const asViewer = await detail(placed.orderId, viewer);
      expect(asViewer.allowedActions).toEqual([]);
      expect(asViewer.editable).toBe(false);
    });

    it('transition without permission → 403; stale version → 409; with both → applied', async () => {
      const placed = await place();
      const { version } = await detail(placed.orderId);

      expect((await transition(placed.orderId, { action: 'cancel', reasonCode: 'customer_request', expectedVersion: version }, viewer).expect(HttpStatus.FORBIDDEN)).body.code).toBe('missing_permission');
      expect((await transition(placed.orderId, { action: 'confirm', expectedVersion: version + 1 }).expect(HttpStatus.CONFLICT)).body.code).toBe('stale_order');
      expect((await detail(placed.orderId)).status).toBe('awaiting_confirmation');

      const confirmed = (await transition(placed.orderId, { action: 'confirm', expectedVersion: version }).expect(HttpStatus.OK)).body as AdminOrderDetail;
      expect(confirmed).toMatchObject({ status: 'confirmed', confirmationMethod: 'staff_call', version: version + 1 });
      expect(confirmed.timeline.at(-1)).toMatchObject({ kind: 'status', to: 'confirmed', source: 'staff', actorName: 'Test order_manager' });
    });
  });

  describe('edits', () => {
    it('lines: reservations follow by delta, ordered prices kept, totals and COD follow', async () => {
      const placed = await place();
      const { version } = await detail(placed.orderId);
      // The price rises after the order: the order keeps its price.
      await ctx.prisma.productVariant.update({ where: { id: shirtId }, data: { price: '3000.00' } });

      const edited = (await edit(placed.orderId, { expectedVersion: version, items: [{ variantId: shirtId, quantity: TWO }, { variantId: capId, quantity: 1 }] }).expect(HttpStatus.OK)).body as AdminOrderDetail;
      expect(edited.version).toBe(version + 1);
      const bySku = edited.items.toSorted((a, b) => a.sku.localeCompare(b.sku)).map((item) => [item.sku, item.quantity, item.unitPrice]);
      expect(bySku).toEqual([
        ['SKU-admin-cap', 1, CAP_PRICE],
        ['SKU-admin-shirt', TWO, SHIRT_PRICE],
      ]);
      const subtotal = TWO * Number(SHIRT_PRICE) + Number(CAP_PRICE);
      expect(edited.totals).toMatchObject({ subtotal: subtotal.toFixed(MONEY_DECIMALS), shippingFee: HOME_FEE, total: (subtotal + Number(HOME_FEE)).toFixed(MONEY_DECIMALS) });
      expect(edited.totals.codAmount).toBe(edited.totals.total);
      expect(await reservedOf(shirtId)).toBe(TWO);
      expect(await reservedOf(capId)).toBe(1);
      const payment = await ctx.prisma.payment.findFirstOrThrow({ where: { orderId: placed.orderId, method: 'cod' } });
      expect(payment.amount.toFixed(MONEY_DECIMALS)).toBe(edited.totals.total);
      expect(await ctx.prisma.auditLog.count({ where: { action: 'order.edited', entityId: placed.orderId } })).toBe(1);

      // Removing a line releases what it held.
      await edit(placed.orderId, { expectedVersion: edited.version, items: [{ variantId: shirtId, quantity: TWO }] }).expect(HttpStatus.OK);
      expect(await reservedOf(capId)).toBe(0);
      expect(await reservedOf(shirtId)).toBe(TWO);
    });

    it('reprice uses today’s prices', async () => {
      const placed = await place();
      const { version } = await detail(placed.orderId);
      await ctx.prisma.productVariant.update({ where: { id: shirtId }, data: { price: '3000.00' } });

      const edited = (await edit(placed.orderId, { expectedVersion: version, reprice: true }).expect(HttpStatus.OK)).body as AdminOrderDetail;
      expect(edited.items[0].unitPrice).toBe('3000.00');
      expect(edited.totals.subtotal).toBe('3000.00');
    });

    it('stale version → 409, nothing changed', async () => {
      const placed = await place();
      const before = await detail(placed.orderId);

      const response = await edit(placed.orderId, { expectedVersion: before.version + 1, items: [{ variantId: shirtId, quantity: THREE }] }).expect(HttpStatus.CONFLICT);
      expect(response.body.code).toBe('stale_order');
      const after = await detail(placed.orderId);
      expect(after.version).toBe(before.version);
      expect(after.items).toEqual(before.items);
      expect(await reservedOf(shirtId)).toBe(1);
    });

    it('edit beyond stock → 409 out_of_stock, nothing changed', async () => {
      const placed = await place();
      const before = await detail(placed.orderId);

      const response = await edit(placed.orderId, { expectedVersion: before.version, items: [{ variantId: shirtId, quantity: 1 }, { variantId: capId, quantity: THREE }] }).expect(HttpStatus.CONFLICT);
      expect(response.body.code).toBe('out_of_stock');
      const after = await detail(placed.orderId);
      expect(after.items).toEqual(before.items);
      expect(after.version).toBe(before.version);
      expect(await reservedOf(capId)).toBe(0);
      expect(await reservedOf(shirtId)).toBe(1);
    });

    it('edit refused with a live shipment', async () => {
      const placed = await place();
      const { version } = await detail(placed.orderId);
      await ctx.prisma.shipment.create({ data: { orderId: placed.orderId, providerId, deliveryMode: 'home', status: 'created', idempotencyKey: `shipment:${placed.orderId}` } });

      expect((await edit(placed.orderId, { expectedVersion: version, items: [{ variantId: shirtId, quantity: TWO }] }).expect(HttpStatus.CONFLICT)).body.code).toBe('live_shipment');
      expect((await detail(placed.orderId)).editable).toBe(false);
      expect(await reservedOf(shirtId)).toBe(1);
    });

    it('destination change quotes delivery again; phone change re-assesses risk', async () => {
      const placed = await place();
      const { version } = await detail(placed.orderId);
      const assessments = await ctx.prisma.riskAssessment.count({ where: { orderId: placed.orderId } });

      const moved = (await edit(placed.orderId, { expectedVersion: version, destination: { wilayaId: WILAYA_A, communeId: COMMUNE_A2, addressLine: 'Rue des Frères, 12' }, customer: { phone: '+213 770 11 22 33' } }).expect(HttpStatus.OK))
        .body as AdminOrderDetail;
      expect(moved.delivery).toMatchObject({ communeId: COMMUNE_A2, communeName: 'A nord', addressLine: 'Rue des Frères, 12' });
      expect(moved.customer.phone).toBe('+213770112233');
      expect(await ctx.prisma.riskAssessment.count({ where: { orderId: placed.orderId } })).toBe(assessments + 1);
    });

    it('a commune outside the wilaya is refused; edits need orders.write', async () => {
      const placed = await place();
      const { version } = await detail(placed.orderId);

      await edit(placed.orderId, { expectedVersion: version, destination: { wilayaId: WILAYA_A, communeId: COMMUNE_B } }).expect(HttpStatus.BAD_REQUEST);
      await http().patch(`/api/orders/${placed.orderId}`).set('Authorization', viewer).send({ expectedVersion: version, reprice: true }).expect(HttpStatus.FORBIDDEN);
    });

    it('a cancelled order cannot be edited', async () => {
      const placed = await place();
      const { version } = await detail(placed.orderId);
      await transition(placed.orderId, { action: 'cancel', reasonCode: 'customer_request', expectedVersion: version }).expect(HttpStatus.OK);

      expect((await edit(placed.orderId, { expectedVersion: version + 1, reprice: true }).expect(HttpStatus.CONFLICT)).body.code).toBe('order_not_editable');
    });
  });

  describe('export', () => {
    it('export audited: CSV of the filtered orders, filters and count in the audit log', async () => {
      const inA = await place({ name: '=HYPERLINK("x")' });
      await place({ wilayaId: WILAYA_B });

      const response = await http().post('/api/orders/export').set('Authorization', manager).send({ wilayaId: WILAYA_A }).expect(HttpStatus.OK);
      expect(response.headers['content-type']).toContain('text/csv');
      expect(response.headers['x-export-rows']).toBe('1');
      const lines = response.text.replace('﻿', '').trim().split('\r\n');
      expect(lines[0]).toContain('order_number');
      expect(lines).toHaveLength(TWO);
      expect(lines[1]).toContain(inA.orderNumber);
      // A name that looks like a formula is neutralised.
      expect(lines[1]).toContain(`"'=HYPERLINK(""x"")"`);

      const audit = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'order.exported' } });
      expect(audit.after).toMatchObject({ filters: { wilayaId: WILAYA_A }, rows: 1, truncated: false });
      expect(JSON.stringify(audit.after)).not.toContain(inA.orderNumber);

      await http().post('/api/orders/export').set('Authorization', viewer).send({}).expect(HttpStatus.FORBIDDEN);
    });
  });
});
