import { HttpStatus } from '@nestjs/common';
import { CUSTOMER_ORDERS_PAGE_SIZE, type AdminCustomerOrdersPage, type CustomerDetail, type CustomerListItem, type CustomerListPage, type CustomerNoteView } from '@nuvora/contracts';
import request from 'supertest';
import { FIXTURE_W1, FIXTURE_W2, createAnalyticsFixture } from './support/analytics-fixture.js';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

const TWO = 2;
const THREE = 3;
const FOUR = 4;
const FIVE = 5;
const LISTED_CUSTOMERS = 6;
const WATCH_DAYS_MS = 864_000_000;

type CustomerSeed = {
  name: string;
  phone: string;
  profile?: { total: number; delivered: number; refused?: number; amount?: string; risk?: 'low' | 'medium' | 'high'; override?: 'trusted' | 'blocked' };
  orders?: { at: string; wilayaId: number }[];
  deleted?: boolean;
};

/** Back-office customers: search, segments, filters (task 4). */
describe('Customers admin (e2e)', () => {
  let ctx: TestContext;
  let manager: string;
  let stock: string;
  let fixture: ReturnType<typeof createAnalyticsFixture>;
  const ids: Record<string, string> = {};
  let sequence = 0;
  const http = () => request(ctx.app.getHttpServer());
  const list = async (query: string): Promise<CustomerListPage> =>
    (await http().get(`/api/customers?${query}`).set('Authorization', manager).expect(HttpStatus.OK)).body as CustomerListPage;
  const names = (page: CustomerListPage) => page.items.map((item) => item.fullName).toSorted((a, b) => a.localeCompare(b));

  const seed = async (customer: CustomerSeed): Promise<void> => {
    const created = await ctx.prisma.customer.create({ data: { fullName: customer.name, phoneE164: customer.phone, deletedAt: customer.deleted ? new Date() : null } });
    ids[customer.name] = created.id;
    if (customer.profile) {
      const { total, delivered, refused = 0, amount = '0.00', risk, override } = customer.profile;
      await ctx.prisma.customerRiskProfile.create({
        data: { customerId: created.id, totalOrders: total, deliveredOrders: delivered, refusedOrders: refused, deliveredAmount: amount, riskLevel: risk ?? 'low', manualOverride: override ?? null },
      });
    }
    await (customer.orders ?? []).reduce(async (previous, order) => {
      await previous;
      sequence += 1;
      await ctx.prisma.order.create({
        data: {
          orderNumber: `CU-${sequence}`, customerId: created.id, shippingFullName: customer.name, shippingPhoneE164: customer.phone,
          wilayaId: order.wilayaId, wilayaName: order.wilayaId === FIXTURE_W1 ? 'Wilaya A' : 'Wilaya B', subtotal: '1000.00', total: '1000.00', codAmount: '1000.00', createdAt: new Date(order.at),
        },
      });
    }, Promise.resolve());
  };

  beforeAll(async () => {
    ctx = await createTestApp();
    fixture = createAnalyticsFixture(ctx.prisma, 'CU');
    await resetDatabase(ctx.prisma);
    await ctx.prisma.storeSetting.deleteMany();
    await fixture.wilayas();
    manager = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'cu-manager@nuvora.test' })));
    stock = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'inventory_manager', email: 'cu-stock@nuvora.test' })));

    await seed({ name: 'Amina Benali', phone: '+213555123456', profile: { total: 1, delivered: 0 }, orders: [{ at: '2026-11-01T10:00:00Z', wilayaId: FIXTURE_W1 }] });
    await seed({
      name: 'Karim Saïdi', phone: '+213661223344', profile: { total: THREE, delivered: TWO, amount: '7000.00' },
      orders: [{ at: '2026-10-01T10:00:00Z', wilayaId: FIXTURE_W1 }, { at: '2026-11-20T10:00:00Z', wilayaId: FIXTURE_W2 }],
    });
    await seed({ name: 'Yacine Haddad', phone: '+213770112233', profile: { total: FIVE, delivered: FOUR, amount: '20000.00' }, orders: [{ at: '2026-11-10T10:00:00Z', wilayaId: FIXTURE_W1 }] });
    await seed({ name: 'Sara Mansouri', phone: '+213550998877', profile: { total: TWO, delivered: 0, refused: TWO, risk: 'high' }, orders: [{ at: '2026-11-05T10:00:00Z', wilayaId: FIXTURE_W1 }] });
    await seed({ name: 'Nadia Kaci', phone: '+213560445566', profile: { total: 1, delivered: 0 }, orders: [{ at: '2026-11-06T10:00:00Z', wilayaId: FIXTURE_W1 }] });
    await ctx.prisma.watchlistEntry.create({ data: { phoneE164: '+213560445566', reason: 'Refusals elsewhere', severity: 'watch', expiresAt: new Date(Date.now() + WATCH_DAYS_MS) } });
    // Placed an order before risk profiles existed: no profile row.
    await seed({ name: 'Omar Zidane', phone: '+213540112233', orders: [{ at: '2026-11-07T10:00:00Z', wilayaId: FIXTURE_W1 }] });
    await seed({ name: 'Effacé Client', phone: '+213540000000', profile: { total: 1, delivered: 1 }, deleted: true });
  });

  afterAll(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.watchlistEntry.deleteMany();
    await ctx.prisma.storeSetting.deleteMany();
    await fixture.cleanWilayas();
    await ctx.app.close();
  });

  it('lists every customer but the erased ones; a customer without risk profile is listed with zeros', async () => {
    const page = await list('');
    expect(page.total).toBe(LISTED_CUSTOMERS);
    const omar = page.items.find((item) => item.fullName === 'Omar Zidane');
    expect(omar).toMatchObject({ orders: 0, delivered: 0, refused: 0, deliveredMoney: '0.00', riskLevel: 'unknown', hasAccount: false, segments: [], wilayaName: 'Wilaya A' });
  });

  it('search by name ignores case and accents', async () => {
    expect(names(await list('q=saidi'))).toEqual(['Karim Saïdi']);
    expect(names(await list('q=AMINA'))).toEqual(['Amina Benali']);
  });

  it('search by phone in any format, and by its leading digits', async () => {
    expect(names(await list(`q=${encodeURIComponent('0555 12 34 56')}`))).toEqual(['Amina Benali']);
    expect(names(await list(`q=${encodeURIComponent('+213555123456')}`))).toEqual(['Amina Benali']);
    expect(names(await list(`q=${encodeURIComponent('0555 12')}`))).toEqual(['Amina Benali']);
    expect(names(await list('q=661223344'))).toEqual(['Karim Saïdi']);
  });

  it('segments: new, returning, VIP (setting), at risk (high risk or watchlist), never delivered', async () => {
    expect(names(await list('segment=new'))).toEqual(['Amina Benali', 'Nadia Kaci']);
    expect(names(await list('segment=returning'))).toEqual(['Karim Saïdi', 'Yacine Haddad']);
    expect(names(await list('segment=vip'))).toEqual(['Yacine Haddad']);
    expect(names(await list('segment=at_risk'))).toEqual(['Nadia Kaci', 'Sara Mansouri']);
    expect(names(await list('segment=never_delivered'))).toEqual(['Sara Mansouri']);
    const yacine = (await list('q=Yacine')).items[0] as CustomerListItem;
    expect(yacine.segments).toEqual(['returning', 'vip']);
    await ctx.prisma.storeSetting.create({ data: { namespace: 'customers', key: 'vipMinDeliveredOrders', value: FIVE } });
    expect(names(await list('segment=vip'))).toEqual([]);
    await ctx.prisma.storeSetting.deleteMany({ where: { namespace: 'customers' } });
  });

  it('wilaya filter uses the wilaya of the last order; sort by delivered money', async () => {
    expect(names(await list(`wilayaId=${FIXTURE_W2}`))).toEqual(['Karim Saïdi']);
    const sorted = await list('sort=delivered_money');
    expect(sorted.items.slice(0, TWO).map((item) => item.fullName)).toEqual(['Yacine Haddad', 'Karim Saïdi']);
  });

  describe('customer page', () => {
    const NOTE_TOO_LONG = 2001;
    const CANCEL_HISTORY_WEIGHT = 15;
    let accountId = '';

    beforeAll(async () => {
      const account = await ctx.prisma.customerAccount.create({ data: { email: 'karim@example.dz', fullName: 'Karim Saïdi' } });
      accountId = account.id;
      const latest = await ctx.prisma.order.findFirstOrThrow({ where: { customerId: ids['Karim Saïdi'] }, orderBy: { createdAt: 'desc' } });
      await ctx.prisma.order.update({ where: { id: latest.id }, data: { customerAccountId: account.id } });
      await ctx.prisma.riskAssessment.create({ data: { orderId: latest.id, score: CANCEL_HISTORY_WEIGHT, level: 'low', triggeredRules: [{ key: 'cancel_history', weight: CANCEL_HISTORY_WEIGHT, version: 1 }], rulesetVersion: 'test' } });
    });

    it('detail: numbers, delivery rate, account link and risk reasons', async () => {
      const detail = (await http().get(`/api/customers/${ids['Karim Saïdi']}`).set('Authorization', manager).expect(HttpStatus.OK)).body as CustomerDetail;
      expect(detail).toMatchObject({
        fullName: 'Karim Saïdi', phone: '+213661223344', orders: THREE, delivered: TWO, deliveryRate: 1, deliveredMoney: '7000.00',
        hasAccount: true, accountId, wilayaName: 'Wilaya B', firstOrderAt: '2026-10-01T10:00:00.000Z', lastOrderAt: '2026-11-20T10:00:00.000Z',
        riskReasons: [{ key: 'cancel_history', weight: CANCEL_HISTORY_WEIGHT }], override: null, watchlisted: false, notes: [],
      });
    });

    it('watchlisted from an active entry on the phone', async () => {
      const detail = (await http().get(`/api/customers/${ids['Nadia Kaci']}`).set('Authorization', manager).expect(HttpStatus.OK)).body as CustomerDetail;
      expect(detail).toMatchObject({ watchlisted: true, segments: ['new', 'at_risk'] });
    });

    it('orders newest first, paginated', async () => {
      const page = (await http().get(`/api/customers/${ids['Karim Saïdi']}/orders`).set('Authorization', manager).expect(HttpStatus.OK)).body as AdminCustomerOrdersPage;
      expect(page).toMatchObject({ total: TWO, page: 1, pageSize: CUSTOMER_ORDERS_PAGE_SIZE });
      expect(page.items.map((item) => item.createdAt)).toEqual(['2026-11-20T10:00:00.000Z', '2026-10-01T10:00:00.000Z']);
      expect(page.items[0]).toMatchObject({ status: 'awaiting_confirmation', total: '1000.00', wilayaName: 'Wilaya B' });
    });

    it('a note: trimmed, signed, audited, then on the page', async () => {
      const note = (await http().post(`/api/customers/${ids['Karim Saïdi']}/notes`).set('Authorization', manager).send({ body: '  Rappeler après 18h  ' }).expect(HttpStatus.CREATED)).body as CustomerNoteView;
      expect(note).toMatchObject({ body: 'Rappeler après 18h', authorName: 'Test order_manager' });
      expect(await ctx.prisma.auditLog.count({ where: { action: 'customer.note_added', entityId: ids['Karim Saïdi'] } })).toBe(1);
      const detail = (await http().get(`/api/customers/${ids['Karim Saïdi']}`).set('Authorization', manager).expect(HttpStatus.OK)).body as CustomerDetail;
      expect(detail.notes.map((item) => item.body)).toEqual(['Rappeler après 18h']);
    });

    it('notes: empty or too long refused; customers.write required; unknown customer 404', async () => {
      const notes = `/api/customers/${ids['Karim Saïdi']}/notes`;
      await http().post(notes).set('Authorization', manager).send({ body: '   ' }).expect(HttpStatus.BAD_REQUEST);
      await http().post(notes).set('Authorization', manager).send({ body: 'x'.repeat(NOTE_TOO_LONG) }).expect(HttpStatus.BAD_REQUEST);
      const marketing = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'marketing_manager', email: 'cu-marketing@nuvora.test' })));
      await http().post(notes).set('Authorization', marketing).send({ body: 'Note' }).expect(HttpStatus.FORBIDDEN);
      await http().get('/api/customers/01a22bc2-9ef8-7ebb-9b22-000000000000').set('Authorization', manager).expect(HttpStatus.NOT_FOUND);
    });
  });

  it('customers.read is required; a bad segment is refused', async () => {
    await http().get('/api/customers').set('Authorization', stock).expect(HttpStatus.FORBIDDEN);
    await http().get('/api/customers?segment=whales').set('Authorization', manager).expect(HttpStatus.BAD_REQUEST);
  });
});
