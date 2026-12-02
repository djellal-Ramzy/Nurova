import { EmailDispatcherService } from '../src/modules/email/email-dispatcher.service.js';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import { NotificationService } from '../src/modules/notifications/notification.service.js';
import { OrderCreationService, type CreationContext, type PlacedOrder } from '../src/modules/orders/order-creation.service.js';
import { OrderTransitionService } from '../src/modules/orders/order-transition.service.js';
import { OutboxWorker } from '../src/modules/outbox/outbox-worker.service.js';
import { createTestApp, resetDatabase, type TestContext } from './support/harness.js';

/** Made-up codes (not official) used only here. */
const WILAYA_ID = 89;
const COMMUNE_ID = 8901;
const STOCK = 20;
const ONE_SECOND_MS = 1000;
const PHONE_SUFFIX_DIGITS = 4;
const TWO = 2;
const CHANNEL_COUNT = 3;
const GUEST: CreationContext = { actor: { type: 'customer', customerAccountId: null }, ipAddress: '41.200.10.11', userAgent: 'test-agent' };
const MARKETING_EVENT = 'promo.test';

/** NotificationService: order events → messages per channel, behind provider interfaces. */
describe('Notifications (e2e)', () => {
  let ctx: TestContext;
  let notifications: NotificationService;
  let variantId: string;
  let phoneSequence = 0;

  beforeAll(async () => {
    ctx = await createTestApp();
    notifications = ctx.app.get(NotificationService);
  });

  beforeEach(async () => {
    ctx.mail.reset();
    await resetDatabase(ctx.prisma);
    await ctx.prisma.notificationMessage.deleteMany();
    await ctx.prisma.adminNotification.deleteMany();
    await ctx.prisma.notificationTemplate.deleteMany({ where: { eventKey: MARKETING_EVENT } });
    await ctx.prisma.notificationRule.deleteMany({ where: { eventKey: MARKETING_EVENT } });
    await ctx.prisma.storeSetting.deleteMany();
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.wilaya.upsert({ where: { id: WILAYA_ID }, update: {}, create: { id: WILAYA_ID, code: String(WILAYA_ID), nameFr: 'Test messages', nameAr: 'رسائل' } });
    await ctx.prisma.commune.upsert({ where: { id: COMMUNE_ID }, update: {}, create: { id: COMMUNE_ID, wilayaId: WILAYA_ID, nameFr: 'Messages centre', nameAr: 'مركز' } });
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
        translations: { create: { locale: 'ar', title: 'قميص', slug: 'notify-shirt' } },
        variants: { create: { sku: 'SKU-notify', title: 'Default', price: '2500.00' } },
      },
      include: { variants: true },
    });
    variantId = product.variants[0].id;
    await ctx.app.get(InventoryService).adjust({ variantId, reason: 'received', delta: STOCK, actorId: null });
    // Templates edited by a test are put back from the defaults.
    await ctx.prisma.notificationTemplate.updateMany({ where: { eventKey: 'order.placed' }, data: { isActive: true } });
  });

  afterAll(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.notificationMessage.deleteMany();
    await ctx.prisma.adminNotification.deleteMany();
    await ctx.prisma.notificationTemplate.deleteMany({ where: { eventKey: MARKETING_EVENT } });
    await ctx.prisma.notificationRule.deleteMany({ where: { eventKey: MARKETING_EVENT } });
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.shippingRule.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await ctx.prisma.commune.deleteMany({ where: { id: COMMUNE_ID } });
    await ctx.prisma.wilaya.deleteMany({ where: { id: WILAYA_ID } });
    await ctx.app.close();
  });

  const place = async (locale: 'ar' | 'fr' | 'en', email: string | null = 'amina@nuvora.test'): Promise<PlacedOrder> => {
    phoneSequence += 1;
    return ctx.app.get(OrderCreationService).create(
      {
        source: { type: 'items', items: [{ variantId, quantity: 1 }] },
        locale,
        customer: { fullName: 'Amina Benali', phone: `0555 99 ${String(phoneSequence).padStart(PHONE_SUFFIX_DIGITS, '0')}`, email },
        destination: { wilayaId: WILAYA_ID, communeId: COMMUNE_ID },
        shipping: { deliveryMode: 'home' },
      },
      GUEST,
    );
  };

  const runOutbox = () => ctx.app.get(OutboxWorker).runDue(new Date());
  const sendEmails = () => ctx.app.get(EmailDispatcherService).dispatchDue(new Date());
  const messagesOf = (orderId: string) => ctx.prisma.notificationMessage.findMany({ where: { orderId }, orderBy: { channel: 'asc' } });

  it('sms/whatsapp skipped_no_provider when not configured; email still sent', async () => {
    const placed = await place('fr');
    await runOutbox();
    const messages = await messagesOf(placed.orderId);
    expect(messages.map(({ channel, status, eventKey }) => ({ channel, status, eventKey }))).toEqual([
      { channel: 'email', status: 'queued', eventKey: 'order.placed' },
      { channel: 'sms', status: 'skipped_no_provider', eventKey: 'order.placed' },
      { channel: 'whatsapp', status: 'skipped_no_provider', eventKey: 'order.placed' },
    ]);
    // The SMS text is kept, ready for when a provider exists; its recipient is the order phone.
    expect(messages[1].recipient.startsWith('+2135')).toBe(true);
    expect(messages[1].renderedBody).toContain(placed.orderNumber);

    await sendEmails();
    expect(ctx.mail.to('amina@nuvora.test')).toHaveLength(1);
    const [email] = ctx.mail.to('amina@nuvora.test');
    expect(email.subject).toBe(`Nous avons reçu votre commande ${placed.orderNumber}`);
    expect(email.text).toContain(`/fr/orders/${placed.orderNumber}`);
    expect(await ctx.prisma.notificationMessage.findFirstOrThrow({ where: { orderId: placed.orderId, channel: 'email' } })).toMatchObject({ status: 'sent', renderedBody: '' });
  });

  it('no e-mail address: no e-mail row, the phone channels still recorded', async () => {
    const placed = await place('ar', null);
    await runOutbox();
    expect((await messagesOf(placed.orderId)).map((message) => message.channel)).toEqual(['sms', 'whatsapp']);
  });

  it('locale fallback ar when the order language has no template', async () => {
    await ctx.prisma.notificationTemplate.updateMany({ where: { eventKey: 'order.placed', locale: 'fr' }, data: { isActive: false } });
    const placed = await place('fr');
    await runOutbox();
    const email = await ctx.prisma.notificationMessage.findFirstOrThrow({ where: { orderId: placed.orderId, channel: 'email' } });
    expect(email).toMatchObject({ locale: 'ar', renderedSubject: `استلمنا طلبك ${placed.orderNumber}` });
  });

  it('dedup blocks second order.placed', async () => {
    const placed = await place('fr');
    await runOutbox();
    const again = await notifications.deliver({ orderId: placed.orderId, event: 'order.placed' });
    expect(again.map((outcome) => outcome.status)).toEqual(['duplicate', 'duplicate', 'duplicate']);
    await ctx.prisma.$transaction(async (tx) => notifications.emit(tx, { orderId: placed.orderId, event: 'order.placed' }));
    await runOutbox();
    expect(await ctx.prisma.notificationMessage.count({ where: { orderId: placed.orderId } })).toBe(CHANNEL_COUNT);
    await sendEmails();
    expect(ctx.mail.sent).toHaveLength(1);
  });

  it('resend allowed with new key', async () => {
    const placed = await place('fr');
    await runOutbox();
    await notifications.resend(placed.orderId, 'order.placed');
    await runOutbox();
    expect(await ctx.prisma.notificationMessage.count({ where: { orderId: placed.orderId, channel: 'email' } })).toBe(TWO);
    await sendEmails();
    expect(ctx.mail.to('amina@nuvora.test')).toHaveLength(TWO);
  });

  it('Arabic e-mail rtl', async () => {
    const placed = await place('ar');
    await runOutbox();
    await sendEmails();
    const [email] = ctx.mail.to('amina@nuvora.test');
    expect(email.html).toContain('<html lang="ar" dir="rtl">');
    expect(email.subject).toBe(`استلمنا طلبك ${placed.orderNumber}`);
    expect(email.html).toContain('عرض طلبي');
  });

  it('marketing needs opt-in', async () => {
    await ctx.prisma.notificationTemplate.create({ data: { eventKey: MARKETING_EVENT, channel: 'email', locale: 'ar', subject: 'عرض خاص', body: 'عرض خاص لك', category: 'marketing' } });
    await ctx.prisma.notificationRule.create({ data: { eventKey: MARKETING_EVENT, channel: 'email' } });
    const placed = await place('ar');
    const refused = await notifications.deliver({ orderId: placed.orderId, event: MARKETING_EVENT });
    expect(refused).toEqual([{ channel: 'email', status: 'skipped_opt_out' }]);

    await ctx.prisma.customer.updateMany({ data: { marketingOptIn: true, marketingOptInAt: new Date() } });
    const sent = await notifications.deliver({ orderId: placed.orderId, event: MARKETING_EVENT, occurrence: 'after-opt-in' });
    expect(sent).toEqual([{ channel: 'email', status: 'queued' }]);
  });

  it('order transitions notify: confirmation queues order.confirmed', async () => {
    const placed = await place('en');
    await runOutbox();
    await ctx.app.get(OrderTransitionService).apply({ orderId: placed.orderId, action: 'confirm', actor: { type: 'system' } });
    await runOutbox();
    const confirmed = await ctx.prisma.notificationMessage.findFirstOrThrow({ where: { orderId: placed.orderId, eventKey: 'order.confirmed', channel: 'email' } });
    expect(confirmed).toMatchObject({ status: 'queued', renderedSubject: `Your order ${placed.orderNumber} is confirmed` });
  });

  it('an order e-mail the provider refuses for good raises an admin alert', async () => {
    await place('fr');
    await runOutbox();
    ctx.mail.failNext(1, false);
    expect(await sendEmails()).toMatchObject({ dead: 1 });
    expect(await ctx.prisma.adminNotification.findFirstOrThrow()).toMatchObject({ type: 'notification_failure', severity: 'warning' });
  });
});
