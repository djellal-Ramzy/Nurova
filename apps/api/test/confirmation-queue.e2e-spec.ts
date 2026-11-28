import { HttpStatus } from '@nestjs/common';
import type { ConfirmationQueueItem, RecordCallResult } from '@nuvora/contracts';
import request from 'supertest';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import { OrderCreationService, type CreationContext, type PlacedOrder } from '../src/modules/orders/order-creation.service.js';
import { SettingsService } from '../src/modules/settings/settings.service.js';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

/** Made-up codes (not official) used only here. */
const WILAYA_ID = 88;
const COMMUNE_ID = 8801;
const STOCK = 30;
const ONE_SECOND_MS = 1000;
const ONE_MINUTE_MS = 60_000;
/** Past the default 10-minute call lock. */
const LOCK_EXPIRED_MINUTES = 11;
const LOCK_EXPIRED_MS = LOCK_EXPIRED_MINUTES * ONE_MINUTE_MS;
const ONE_HOUR_MS = 3_600_000;
const HALF_HOUR_MS = 1_800_000;
const PHONE_SUFFIX_DIGITS = 4;
const TWO = 2;
const CALL_SECONDS = 95;
const GUEST: CreationContext = { actor: { type: 'customer', customerAccountId: null }, ipAddress: '41.200.10.12', userAgent: 'test-agent' };

/** GET /orders/confirmation-queue/next, POST /orders/:id/calls, …/release, /notes. */
describe('Confirmation queue (e2e)', () => {
  let ctx: TestContext;
  let variantId: string;
  let agentA: string;
  let agentB: string;
  let agentAId: string;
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
    await ctx.prisma.wilaya.upsert({ where: { id: WILAYA_ID }, update: {}, create: { id: WILAYA_ID, code: String(WILAYA_ID), nameFr: 'Test appels', nameAr: 'اتصالات' } });
    await ctx.prisma.commune.upsert({ where: { id: COMMUNE_ID }, update: {}, create: { id: COMMUNE_ID, wilayaId: WILAYA_ID, nameFr: 'Appels centre', nameAr: 'مركز' } });
    const providerId = (await ctx.prisma.deliveryProvider.findUniqueOrThrow({ where: { code: 'yalidine' } })).id;
    const connectionId = (await ctx.prisma.deliveryProviderAccount.create({ data: { providerId, label: 'Yalidine (manual)', connectionMode: 'manual', status: 'connected', isDefault: true } })).id;
    await ctx.prisma.providerLocationMapping.create({
      data: { providerId, accountId: connectionId, wilayaId: WILAYA_ID, communeId: null, externalCode: String(WILAYA_ID), status: 'confirmed', matchMethod: 'manual', source: 'manual', isDeliverable: true, supportsHome: true, supportsStopDesk: true },
    });
    await ctx.prisma.shippingRate.create({ data: { providerId, accountId: connectionId, wilayaId: WILAYA_ID, deliveryMode: 'home', customerFee: '600.00', carrierCost: '450.00', source: 'manual' } });
    const product = await ctx.prisma.product.create({
      data: {
        status: 'active',
        publishedAt: new Date(Date.now() - ONE_SECOND_MS),
        translations: { create: { locale: 'ar', title: 'قميص', slug: 'queue-shirt' } },
        variants: { create: { sku: 'SKU-queue', title: 'Default', price: '2500.00' } },
      },
      include: { variants: true },
    });
    variantId = product.variants[0].id;
    await ctx.app.get(InventoryService).adjust({ variantId, reason: 'received', delta: STOCK, actorId: null });

    const a = await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'agent-a@nuvora.test' });
    const b = await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'agent-b@nuvora.test' });
    agentAId = a.id;
    agentA = bearer(await login(ctx.app, a));
    agentB = bearer(await login(ctx.app, b));
  });

  afterAll(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.commune.deleteMany({ where: { id: COMMUNE_ID } });
    await ctx.prisma.wilaya.deleteMany({ where: { id: WILAYA_ID } });
    await ctx.app.close();
  });

  const place = async (): Promise<PlacedOrder> => {
    phoneSequence += 1;
    return ctx.app.get(OrderCreationService).create(
      {
        source: { type: 'items', items: [{ variantId, quantity: 1 }] },
        locale: 'ar',
        customer: { fullName: 'Amina Benali', phone: `0555 44 ${String(phoneSequence).padStart(PHONE_SUFFIX_DIGITS, '0')}` },
        destination: { wilayaId: WILAYA_ID, communeId: COMMUNE_ID, addressLine: 'Cité 200 logements' },
        shipping: { deliveryMode: 'home' },
      },
      GUEST,
    );
  };

  const next = (agent: string) => http().get('/api/orders/confirmation-queue/next').set('Authorization', agent);
  const call = (agent: string, orderId: string, body: object) => http().post(`/api/orders/${orderId}/calls`).set('Authorization', agent).send(body);
  const backdate = (orderId: string, ms: number) => ctx.prisma.order.update({ where: { id: orderId }, data: { createdAt: new Date(Date.now() - ms) } });

  it('two agents never get the same order; an agent keeps getting the order they hold', async () => {
    const first = await place();
    const second = await place();
    await backdate(first.orderId, TWO * ONE_MINUTE_MS);
    const [forA, forB] = await Promise.all([next(agentA).expect(HttpStatus.OK), next(agentB).expect(HttpStatus.OK)]);
    const ids = [(forA.body as ConfirmationQueueItem).orderId, (forB.body as ConfirmationQueueItem).orderId];
    expect(new Set(ids)).toEqual(new Set([first.orderId, second.orderId]));
    expect((await next(agentA).expect(HttpStatus.OK)).body).toMatchObject({ orderId: ids[0] });

    // Nothing left for a third agent: 204.
    const c = await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'agent-c@nuvora.test' });
    await next(bearer(await login(ctx.app, c))).expect(HttpStatus.NO_CONTENT);

    // A released order goes back to the queue.
    await http().post(`/api/orders/${ids[0]}/confirmation-queue/release`).set('Authorization', agentA).expect(HttpStatus.NO_CONTENT);
    await http().post(`/api/orders/${ids[0]}/confirmation-queue/release`).set('Authorization', agentB).expect(HttpStatus.CONFLICT);
  });

  it('expired lock reclaimable, and the former holder can no longer record a call', async () => {
    const placed = await place();
    await next(agentA).expect(HttpStatus.OK);
    await next(agentB).expect(HttpStatus.NO_CONTENT);
    await ctx.prisma.order.update({ where: { id: placed.orderId }, data: { lockedAt: new Date(Date.now() - LOCK_EXPIRED_MS) } });
    expect((await next(agentB).expect(HttpStatus.OK)).body).toMatchObject({ orderId: placed.orderId });
    const stale = await call(agentA, placed.orderId, { outcome: 'no_answer' }).expect(HttpStatus.CONFLICT);
    expect(stale.body).toMatchObject({ code: 'not_locked' });
  });

  it('callbacks first, and a callback set for later waits', async () => {
    const older = await place();
    const later = await place();
    const due = await place();
    await backdate(older.orderId, TWO * ONE_MINUTE_MS);
    await ctx.prisma.order.update({ where: { id: due.orderId }, data: { callbackAt: new Date(Date.now() - ONE_MINUTE_MS), confirmationStatus: 'callback' } });
    await ctx.prisma.order.update({ where: { id: later.orderId }, data: { callbackAt: new Date(Date.now() + ONE_HOUR_MS), confirmationStatus: 'callback' } });

    expect((await next(agentA).expect(HttpStatus.OK)).body).toMatchObject({ orderId: due.orderId, confirmationStatus: 'callback' });
    expect((await next(agentB).expect(HttpStatus.OK)).body).toMatchObject({ orderId: older.orderId });
    const c = await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'agent-c@nuvora.test' });
    await next(bearer(await login(ctx.app, c))).expect(HttpStatus.NO_CONTENT);
  });

  it('a callback call schedules the order and returns it to the queue', async () => {
    const placed = await place();
    await next(agentA).expect(HttpStatus.OK);
    await call(agentA, placed.orderId, { outcome: 'callback' }).expect(HttpStatus.BAD_REQUEST);
    const at = new Date(Date.now() + HALF_HOUR_MS).toISOString();
    const result = (await call(agentA, placed.orderId, { outcome: 'callback', callbackAt: at, note: 'Rappeler après 17 h' }).expect(HttpStatus.OK)).body as RecordCallResult;
    expect(result).toMatchObject({ status: 'awaiting_confirmation', confirmationStatus: 'callback', attemptCount: 1, callbackAt: at });
    await next(agentB).expect(HttpStatus.NO_CONTENT);
  });

  it('confirmed → T2 with method staff_call', async () => {
    const placed = await place();
    await next(agentA).expect(HttpStatus.OK);
    const result = (await call(agentA, placed.orderId, { outcome: 'confirmed', durationSec: CALL_SECONDS, note: 'Adresse vérifiée' }).expect(HttpStatus.OK)).body as RecordCallResult;
    expect(result).toMatchObject({ status: 'confirmed', confirmationStatus: 'confirmed', attemptCount: 1, cancelledAsUnreachable: false });
    const order = await ctx.prisma.order.findUniqueOrThrow({ where: { id: placed.orderId }, include: { verifications: true } });
    expect(order).toMatchObject({ confirmationMethod: 'staff_call', assignedAgentId: null, lockedAt: null });
    expect(order.verifications).toEqual([expect.objectContaining({ channel: 'call', outcome: 'confirmed', attemptNo: 1, durationSec: CALL_SECONDS, agentId: agentAId })]);
    const history = await ctx.prisma.orderStatusHistory.findFirstOrThrow({ where: { orderId: placed.orderId, toValue: 'confirmed', field: 'status' } });
    expect(history).toMatchObject({ source: 'staff', actorId: agentAId });
  });

  it('reaching confirmation.maxCallAttempts (set to 2) cancels as unreachable', async () => {
    await ctx.app.get(SettingsService).update('confirmation', { maxCallAttempts: TWO }, { actorId: null });
    const placed = await place();
    await next(agentA).expect(HttpStatus.OK);
    const first = (await call(agentA, placed.orderId, { outcome: 'no_answer' }).expect(HttpStatus.OK)).body as RecordCallResult;
    expect(first).toMatchObject({ status: 'awaiting_confirmation', attemptCount: 1, cancelledAsUnreachable: false });
    expect((await next(agentA).expect(HttpStatus.OK)).body).toMatchObject({ orderId: placed.orderId, attemptCount: 1, maxAttempts: TWO, calls: [{ outcome: 'no_answer' }] });
    const second = (await call(agentA, placed.orderId, { outcome: 'no_answer' }).expect(HttpStatus.OK)).body as RecordCallResult;
    expect(second).toMatchObject({ status: 'cancelled', attemptCount: TWO, cancelledAsUnreachable: true });
    expect(await ctx.prisma.order.findUniqueOrThrow({ where: { id: placed.orderId } })).toMatchObject({ cancelReason: 'unreachable' });
    await next(agentA).expect(HttpStatus.NO_CONTENT);
  });

  it('staff cancel needs a reason; a cancelled order cannot be called again', async () => {
    const placed = await place();
    await next(agentA).expect(HttpStatus.OK);
    await call(agentA, placed.orderId, { outcome: 'cancelled' }).expect(HttpStatus.BAD_REQUEST);
    await call(agentA, placed.orderId, { outcome: 'cancelled', cancelReason: 'changed_mind' }).expect(HttpStatus.OK);
    const again = await call(agentA, placed.orderId, { outcome: 'no_answer' }).expect(HttpStatus.CONFLICT);
    expect(again.body).toMatchObject({ code: 'not_awaiting_confirmation' });
  });

  it('notes and calls audited', async () => {
    const placed = await place();
    await http().post(`/api/orders/${placed.orderId}/notes`).set('Authorization', agentA).send({ body: 'Client préfère WhatsApp' }).expect(HttpStatus.NO_CONTENT);
    await next(agentA).expect(HttpStatus.OK);
    await call(agentA, placed.orderId, { outcome: 'suspicious', note: 'Nom différent' }).expect(HttpStatus.OK);
    expect(await ctx.prisma.order.findUniqueOrThrow({ where: { id: placed.orderId } })).toMatchObject({ status: 'awaiting_confirmation', confirmationStatus: 'manual_review' });

    const audit = await ctx.prisma.auditLog.findMany({ where: { entityId: placed.orderId, action: { in: ['order.note_added', 'order.call_recorded'] } }, orderBy: { createdAt: 'asc' } });
    expect(audit.map((entry) => ({ action: entry.action, actorId: entry.actorId }))).toEqual([
      { action: 'order.note_added', actorId: agentAId },
      { action: 'order.call_recorded', actorId: agentAId },
    ]);
    // The note shows up for the next agent, with the call.
    expect((await next(agentB).expect(HttpStatus.OK)).body).toMatchObject({ held: true, notes: [{ body: 'Client préfère WhatsApp' }], calls: [{ outcome: 'suspicious', note: 'Nom différent' }] });
  });

  it('only staff with orders.confirm use the queue', async () => {
    const marketing = await createUser(ctx.prisma, { roleKey: 'marketing_manager', email: 'marketing@nuvora.test' });
    await next(bearer(await login(ctx.app, marketing))).expect(HttpStatus.FORBIDDEN);
    await http().get('/api/orders/confirmation-queue/next').expect(HttpStatus.UNAUTHORIZED);
  });
});
