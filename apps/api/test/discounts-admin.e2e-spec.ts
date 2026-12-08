import { HttpStatus } from '@nestjs/common';
import type { CampaignDetail, CampaignListItem, CouponView, DiscountDetail, DiscountListItem, DiscountOrderRow, DiscountsPage, MediaSignature } from '@nuvora/contracts';
import { COUPON_CODE_PATTERN, GENERATED_CODE_LENGTH } from '@nuvora/validation';
import request from 'supertest';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';
import { FakeMediaStorage } from './support/fake-media-storage.js';

/** Not an official code, used only here. */
const WILAYA_ID = 95;
const DAY_MS = 86_400_000;
const ONE_USE = 1;
const TWO = 2;
const NONE = 0;
const TEN_PERCENT = 10;
const TWENTY_PERCENT = 20;
const THIRTY_PERCENT = 30;
const PHONE_DIGITS = 4;
const ID_PREFIX = 8;
const CAP = 3000;
const MINIMUM = 5000;
const LIMIT = 100;
const CODE_LIMIT = 5;

const iso = (offsetMs: number): string => new Date(Date.now() + offsetMs).toISOString();
const title = (ar: string) => ({ ar, fr: null, en: null });

const basket = (overrides: Record<string, unknown> = {}) => ({
  kind: 'basket',
  name: 'Bienvenue',
  title: title('مرحبا'),
  method: 'code',
  valueType: 'percentage',
  value: TEN_PERCENT,
  ...overrides,
});

const campaignBody = (overrides: Record<string, unknown> = {}) => ({
  kind: 'campaign',
  name: 'Soldes hiver',
  title: title('تخفيضات الشتاء'),
  slug: 'soldes-hiver',
  valueType: 'percentage',
  value: TWENTY_PERCENT,
  target: 'store',
  startsAt: iso(-DAY_MS),
  endsAt: iso(DAY_MS),
  showCountdown: true,
  ...overrides,
});

/** The back office for discounts, codes and campaigns (spec §7–8). */
describe('Discounts admin API (e2e)', () => {
  let ctx: TestContext;
  let media: FakeMediaStorage;
  let writer: string;
  let outsider: string;
  let sequence = 0;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    media = new FakeMediaStorage();
    ctx = await createTestApp({}, {}, { media });
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    media.reset();
    await ctx.prisma.wilaya.upsert({ where: { id: WILAYA_ID }, update: {}, create: { id: WILAYA_ID, code: String(WILAYA_ID), nameFr: 'Test remises admin', nameAr: 'إدارة' } });
    writer = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'marketing_manager', email: 'marketing@nuvora.test' })));
    outsider = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'inventory_manager', email: 'stock@nuvora.test' })));
  });

  afterAll(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.wilaya.deleteMany({ where: { id: WILAYA_ID } });
    await ctx.app.close();
  });

  const create = (body: object, authorization = writer) => http().post('/api/discounts').set('Authorization', authorization).send(body);
  /** Either detail shape: the tests read the fields of the kind they created. */
  type AnyDetail = Omit<DiscountDetail, 'kind' | 'status'> & Omit<CampaignDetail, 'kind' | 'status' | 'valueType' | 'value'> & { kind: string; status: string; value: string | null };
  const created = async (body: object): Promise<AnyDetail> => (await create(body).expect(HttpStatus.CREATED)).body as AnyDetail;
  const addCode = (id: string, body: object) => http().post(`/api/discounts/${id}/codes`).set('Authorization', writer).send(body);
  const list = async <T>(query: string): Promise<DiscountsPage<T>> => (await http().get(`/api/discounts?${query}`).set('Authorization', writer).expect(HttpStatus.OK)).body as DiscountsPage<T>;

  /** An order that used a discount, written directly (the checkout flow is covered elsewhere). */
  const orderWith = async (discountId: string, status: string, total: string, options: { line?: { quantity: number } } = {}) => {
    sequence += 1;
    const customer = await ctx.prisma.customer.create({ data: { fullName: 'Amina', phoneE164: `+21366100${String(sequence).padStart(PHONE_DIGITS, '0')}` } });
    const order = await ctx.prisma.order.create({
      data: {
        orderNumber: `NV-DISC-${sequence}-${customer.id.slice(0, ID_PREFIX)}`,
        customerId: customer.id,
        shippingFullName: 'Amina',
        shippingPhoneE164: customer.phoneE164,
        wilayaId: WILAYA_ID,
        wilayaName: 'Test',
        status,
        subtotal: total,
        total,
        codAmount: total,
        items: { create: { productTitle: 'Shirt', sku: `SKU-${sequence}`, quantity: options.line?.quantity ?? 1, unitPrice: total, listPrice: total, lineTotal: total } },
      },
      include: { items: true },
    });
    await ctx.prisma.orderDiscount.create({
      data: { orderId: order.id, discountId, label: 'x', valueType: 'percentage', amount: '100.00', target: options.line ? 'line' : 'order', orderItemId: options.line ? order.items[0].id : null },
    });
    if (!options.line) await ctx.prisma.couponRedemption.create({ data: { discountId, customerId: customer.id, orderId: order.id, status: status === 'cancelled' ? 'reversed' : 'applied' } });
    return order;
  };

  it('marketing manager creates a code discount with two codes', async () => {
    const discount = await created(basket({ maxDiscountAmount: CAP, minSubtotal: MINIMUM, firstOrderOnly: true, usageLimit: LIMIT }));
    expect(discount).toMatchObject({ kind: 'basket', name: 'Bienvenue', method: 'code', valueType: 'percentage', value: '10.00', maxDiscountAmount: '3000.00', minSubtotal: '5000.00', firstOrderOnly: true, usageLimit: LIMIT, status: 'live' });
    await addCode(discount.id, { code: ' amina10 ', source: 'influencer:amina' }).expect(HttpStatus.CREATED);
    await addCode(discount.id, { code: 'KARIM10' }).expect(HttpStatus.CREATED);
    const detail = (await http().get(`/api/discounts/${discount.id}`).set('Authorization', writer).expect(HttpStatus.OK)).body as DiscountDetail;
    expect(detail.coupons.map((coupon) => coupon.code).toSorted()).toEqual(['AMINA10', 'KARIM10']);
    expect(detail.coupons.find((coupon) => coupon.code === 'AMINA10')?.source).toBe('influencer:amina');
    expect(detail.codes).toBe(TWO);
  });

  it('duplicate code → 409 code_taken', async () => {
    const first = await created(basket());
    const second = await created(basket({ name: 'Autre' }));
    await addCode(first.id, { code: 'SAME10' }).expect(HttpStatus.CREATED);
    const taken = await addCode(second.id, { code: 'same10' }).expect(HttpStatus.CONFLICT);
    expect(taken.body).toMatchObject({ code: 'code_taken' });
  });

  it('generated code matches pattern; codes can be stopped', async () => {
    const discount = await created(basket());
    const coupon = (await addCode(discount.id, {}).expect(HttpStatus.CREATED)).body as CouponView;
    expect(coupon.code).toMatch(COUPON_CODE_PATTERN);
    expect(coupon.code).toHaveLength(GENERATED_CODE_LENGTH);
    const stopped = (await http().patch(`/api/discounts/${discount.id}/codes/${coupon.id}`).set('Authorization', writer).send({ isActive: false, usageLimit: CODE_LIMIT }).expect(HttpStatus.OK)).body as CouponView;
    expect(stopped).toMatchObject({ isActive: false, usageLimit: CODE_LIMIT });
    const automatic = await created(basket({ method: 'automatic' }));
    await addCode(automatic.id, {}).expect(HttpStatus.CONFLICT);
  });

  it('campaign create needs dates and slug; slug taken → 409', async () => {
    const campaign = await created(campaignBody());
    expect(campaign).toMatchObject({ kind: 'campaign', slug: 'soldes-hiver', target: 'store', value: '20.00', showCountdown: true, status: 'live', isActive: true });
    await create(campaignBody({ slug: undefined })).expect(HttpStatus.BAD_REQUEST);
    await create(campaignBody({ endsAt: undefined, slug: 'other' })).expect(HttpStatus.BAD_REQUEST);
    const taken = await create(campaignBody({ name: 'Copie' })).expect(HttpStatus.CONFLICT);
    expect(taken.body).toMatchObject({ code: 'slug_taken' });
    const category = await ctx.prisma.category.create({ data: { path: '' } });
    const scoped = await created(campaignBody({ slug: 'mode', target: 'categories', categoryIds: [category.id] }));
    expect(scoped.categoryIds).toEqual([category.id]);
    const edited = (await http().patch(`/api/discounts/${scoped.id}`).set('Authorization', writer).send(campaignBody({ slug: 'mode', value: THIRTY_PERCENT })).expect(HttpStatus.OK)).body as CampaignDetail;
    expect(edited).toMatchObject({ value: '30.00', target: 'store', categoryIds: [] });
  });

  it('list status: scheduled/live/ended/stopped/used_up', async () => {
    await created(basket({ name: 'Later', startsAt: iso(DAY_MS) }));
    await created(basket({ name: 'Now' }));
    await created(basket({ name: 'Past', endsAt: iso(-DAY_MS), startsAt: iso(-TWO * DAY_MS) }));
    await created(basket({ name: 'Off', isActive: false }));
    const usedUp = await created(basket({ name: 'Gone', usageLimit: ONE_USE }));
    await ctx.prisma.discount.update({ where: { id: usedUp.id }, data: { usageCount: ONE_USE } });
    await created(campaignBody());
    const page = await list<DiscountListItem>('kind=basket');
    expect(Object.fromEntries(page.items.map((item) => [item.name, item.status]))).toEqual({ Later: 'scheduled', Now: 'live', Past: 'ended', Off: 'stopped', Gone: 'used_up' });
    expect((await list<DiscountListItem>('kind=basket&status=used_up')).items.map((item) => item.name)).toEqual(['Gone']);
    expect((await list<CampaignListItem>('kind=campaign')).items.map((item) => item.slug)).toEqual(['soldes-hiver']);
    expect((await list<DiscountListItem>('kind=basket&q=pas')).items.map((item) => item.name)).toEqual(['Past']);
  });

  it('stats count only non-cancelled orders', async () => {
    const discount = await created(basket());
    await orderWith(discount.id, 'confirmed', '3000.00');
    await orderWith(discount.id, 'cancelled', '9000.00');
    const [row] = (await list<DiscountListItem>('kind=basket')).items;
    expect(row).toMatchObject({ uses: ONE_USE, sales: '3000.00' });
    const campaign = await created(campaignBody());
    await orderWith(campaign.id, 'delivered', '4000.00', { line: { quantity: TWO } });
    await orderWith(campaign.id, 'cancelled', '4000.00', { line: { quantity: TWO } });
    const [sale] = (await list<CampaignListItem>('kind=campaign')).items;
    expect(sale).toMatchObject({ units: TWO, sales: '4000.00' });
    const orders = (await http().get(`/api/discounts/${discount.id}/orders`).set('Authorization', writer).expect(HttpStatus.OK)).body as DiscountsPage<DiscountOrderRow>;
    expect(orders.total).toBe(TWO);
    expect(orders.items[0]).toMatchObject({ amount: '100.00' });
  });

  it('role without discounts.* → 403', async () => {
    await http().get('/api/discounts').set('Authorization', outsider).expect(HttpStatus.FORBIDDEN);
    await create(basket(), outsider).expect(HttpStatus.FORBIDDEN);
    await http().get('/api/discounts').expect(HttpStatus.UNAUTHORIZED);
  });

  it('delete is soft and keeps order rows', async () => {
    const discount = await created(basket());
    await orderWith(discount.id, 'confirmed', '3000.00');
    await http().delete(`/api/discounts/${discount.id}`).set('Authorization', writer).expect(HttpStatus.NO_CONTENT);
    const row = await ctx.prisma.discount.findUniqueOrThrow({ where: { id: discount.id } });
    expect(row.deletedAt).not.toBeNull();
    expect(row.isActive).toBe(false);
    expect(await ctx.prisma.orderDiscount.count({ where: { discountId: discount.id } })).toBe(ONE_USE);
    expect((await list<DiscountListItem>('kind=basket')).items).toHaveLength(NONE);
    await http().get(`/api/discounts/${discount.id}`).set('Authorization', writer).expect(HttpStatus.NOT_FOUND);
  });

  it('banner set from verified upload, foreign folder refused', async () => {
    const campaign = await created(campaignBody());
    const signature = (await http().post('/api/discounts/media/signatures').set('Authorization', writer).send({}).expect(HttpStatus.CREATED)).body as MediaSignature;
    expect(signature.publicId).toContain('campaign-');
    media.upload(signature.publicId);
    const withBanner = (await http().put(`/api/discounts/${campaign.id}/banner`).set('Authorization', writer).send({ publicId: signature.publicId }).expect(HttpStatus.OK)).body as CampaignDetail;
    expect(withBanner.bannerUrl).toBe(media.deliveryUrl('image', signature.publicId));
    const foreign = 'elsewhere/campaign-x';
    await ctx.prisma.cloudinaryUpload.create({ data: { publicId: foreign, kind: 'image', requestedBy: null } });
    media.upload(foreign);
    const refused = await http().put(`/api/discounts/${campaign.id}/banner`).set('Authorization', writer).send({ publicId: foreign }).expect(HttpStatus.BAD_REQUEST);
    expect(refused.body).toMatchObject({ code: 'foreign_folder' });
    const cleared = (await http().delete(`/api/discounts/${campaign.id}/banner`).set('Authorization', writer).expect(HttpStatus.OK)).body as CampaignDetail;
    expect(cleared.bannerUrl).toBeNull();
  });

  it('audit rows written', async () => {
    const discount = await created(basket());
    await addCode(discount.id, { code: 'AUDIT10' }).expect(HttpStatus.CREATED);
    await http().delete(`/api/discounts/${discount.id}`).set('Authorization', writer).expect(HttpStatus.NO_CONTENT);
    const actions = (await ctx.prisma.auditLog.findMany({ where: { entityType: 'discount', entityId: discount.id }, orderBy: { createdAt: 'asc' } })).map((row) => row.action);
    expect(actions).toEqual(['discount.created', 'discount.code_created', 'discount.deleted']);
  });
});
