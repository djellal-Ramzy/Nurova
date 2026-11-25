import { HttpStatus } from '@nestjs/common';
import request from 'supertest';
import { PasswordHasherService } from '../src/common/security/password-hasher.service.js';
import { UnsubscribeTokensService } from '../src/modules/customer-account/unsubscribe-tokens.service.js';
import { createTestApp, resetDatabase, type TestContext } from './support/harness.js';

const EMAIL = 'amina@example.test';
const PASSWORD = 'Sunlit-Courtyard-2026!';
/** Official wilaya codes and an ONS commune code. */
const ALGIERS_CODE = 16;
const ORAN_CODE = 31;
const BAB_EZZOUAR_CODE = 1610;
const UNKNOWN_WILAYA = 99;
const ALGIERS = { id: ALGIERS_CODE, code: '16', nameFr: 'Alger', nameAr: 'الجزائر' };
const ORAN = { id: ORAN_CODE, code: '31', nameFr: 'Oran', nameAr: 'وهران' };
const BAB_EZZOUAR = { id: BAB_EZZOUAR_CODE, wilayaId: ALGIERS.id, nameFr: 'Bab Ezzouar', nameAr: 'باب الزوار' };
const ORDER_TOTAL = 4500;

type Address = { id: string; isDefault: boolean };

/** What a signed-in customer manages: profile, addresses, consent, orders, and the account itself. */
describe('Customer account (e2e)', () => {
  let ctx: TestContext;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.prisma.wilaya.upsert({ where: { id: ALGIERS.id }, update: {}, create: ALGIERS });
    await ctx.prisma.wilaya.upsert({ where: { id: ORAN.id }, update: {}, create: ORAN });
    await ctx.prisma.commune.upsert({ where: { id: BAB_EZZOUAR.id }, update: {}, create: BAB_EZZOUAR });
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    ctx.mail.reset();
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const createAccount = async (email = EMAIL) =>
    ctx.prisma.customerAccount.create({
      data: {
        email,
        fullName: 'Amina Benali',
        passwordHash: await ctx.app.get(PasswordHasherService).hash(PASSWORD),
        emailVerifiedAt: new Date(),
        onboardingCompletedAt: new Date(),
        marketingEmailOptIn: true,
      },
    });

  const signIn = async (email = EMAIL): Promise<string> => {
    const response = await http().post('/api/customer/auth/login').send({ email, password: PASSWORD }).expect(HttpStatus.OK);
    return `Bearer ${String(response.body.accessToken)}`;
  };

  const addAddress = (authorization: string, body: Record<string, unknown>) =>
    http().post('/api/customer/me/addresses').set('Authorization', authorization).send(body);

  describe('profile', () => {
    it('updates name, phone and language', async () => {
      await createAccount();
      const response = await http()
        .patch('/api/customer/me')
        .set('Authorization', await signIn())
        .send({ fullName: 'Amina B.', phone: '0661 12 34 56', locale: 'fr' })
        .expect(HttpStatus.OK);
      expect(response.body).toMatchObject({ fullName: 'Amina B.', phone: '+213661123456', locale: 'fr' });
    });
  });

  describe('addresses', () => {
    it('makes the first address the default, and keeps one default at a time', async () => {
      await createAccount();
      const authorization = await signIn();
      const first = (await addAddress(authorization, { wilayaId: ALGIERS.id, addressLine: 'Cité 1' }).expect(HttpStatus.CREATED)).body as Address;
      expect(first.isDefault).toBe(true);
      const second = (
        await addAddress(authorization, { wilayaId: ORAN.id, addressLine: 'Rue 2', isDefault: true }).expect(HttpStatus.CREATED)
      ).body as Address;

      const list = (await http().get('/api/customer/me/addresses').set('Authorization', authorization).expect(HttpStatus.OK))
        .body as Address[];
      expect(list.filter((address) => address.isDefault).map((address) => address.id)).toEqual([second.id]);
    });

    it('requires the commune to belong to the wilaya', async () => {
      await createAccount();
      const authorization = await signIn();
      await addAddress(authorization, { wilayaId: ORAN.id, communeId: BAB_EZZOUAR.id }).expect(HttpStatus.BAD_REQUEST);
      await addAddress(authorization, { wilayaId: ALGIERS.id, communeId: BAB_EZZOUAR.id }).expect(HttpStatus.CREATED);
    });

    it('refuses an unknown wilaya', async () => {
      await createAccount();
      await addAddress(await signIn(), { wilayaId: UNKNOWN_WILAYA }).expect(HttpStatus.BAD_REQUEST);
    });

    it("hides another customer's address", async () => {
      await createAccount('other@example.test');
      const theirs = (await addAddress(await signIn('other@example.test'), { wilayaId: ALGIERS.id }).expect(HttpStatus.CREATED))
        .body as Address;
      await createAccount();
      const mine = await signIn();
      await http().patch(`/api/customer/me/addresses/${theirs.id}`).set('Authorization', mine).send({ landmark: 'x' }).expect(HttpStatus.NOT_FOUND);
      await http().delete(`/api/customer/me/addresses/${theirs.id}`).set('Authorization', mine).expect(HttpStatus.NOT_FOUND);
    });

    it('updates and deletes my address', async () => {
      await createAccount();
      const authorization = await signIn();
      const address = (await addAddress(authorization, { wilayaId: ALGIERS.id }).expect(HttpStatus.CREATED)).body as Address;
      await http()
        .patch(`/api/customer/me/addresses/${address.id}`)
        .set('Authorization', authorization)
        .send({ landmark: 'Near the mosque' })
        .expect(HttpStatus.OK);
      await http().delete(`/api/customer/me/addresses/${address.id}`).set('Authorization', authorization).expect(HttpStatus.NO_CONTENT);
      expect(await ctx.prisma.accountAddress.count()).toBe(0);
    });
  });

  describe('marketing consent', () => {
    it('records every change in the consent history', async () => {
      const account = await createAccount();
      const authorization = await signIn();
      await http().put('/api/customer/me/consents/marketing-email').set('Authorization', authorization).send({ granted: false }).expect(HttpStatus.NO_CONTENT);
      await http().put('/api/customer/me/consents/marketing-email').set('Authorization', authorization).send({ granted: true }).expect(HttpStatus.NO_CONTENT);

      const history = await ctx.prisma.accountConsent.findMany({ where: { customerAccountId: account.id }, orderBy: { createdAt: 'asc' } });
      expect(history.map(({ granted, source }) => ({ granted, source }))).toEqual([
        { granted: false, source: 'account' },
        { granted: true, source: 'account' },
      ]);
    });

    it('lets the unsubscribe link withdraw consent without signing in', async () => {
      const account = await createAccount();
      const token = ctx.app.get(UnsubscribeTokensService).sign(account.id);
      await http().post('/api/customer/unsubscribe').query({ token }).expect(HttpStatus.OK);
      const after = await ctx.prisma.customerAccount.findUniqueOrThrow({ where: { id: account.id } });
      expect(after.marketingEmailOptIn).toBe(false);
      expect(await ctx.prisma.accountConsent.findFirst({ where: { source: 'unsubscribe_link' } })).toMatchObject({ granted: false });
    });

    it('refuses a forged unsubscribe link', async () => {
      const account = await createAccount();
      await http().post('/api/customer/unsubscribe').query({ token: `${account.id}.forged` }).expect(HttpStatus.BAD_REQUEST);
    });
  });

  describe('orders', () => {
    it('is empty for a new account and lists only my orders', async () => {
      const mine = await createAccount();
      const other = await createAccount('other@example.test');
      const authorization = await signIn();
      const empty = await http().get('/api/customer/me/orders').set('Authorization', authorization).expect(HttpStatus.OK);
      expect(empty.body).toMatchObject({ items: [], total: 0 });

      const buyer = await ctx.prisma.customer.create({ data: { phoneE164: '+213555000001', fullName: 'Amina' } });
      const order = (number: string, customerAccountId: string) =>
        ctx.prisma.order.create({
          data: {
            orderNumber: number,
            customerId: buyer.id,
            customerAccountId,
            shippingFullName: 'Amina',
            shippingPhoneE164: '+213555000001',
            wilayaId: ALGIERS.id,
            wilayaName: 'Alger',
            subtotal: ORDER_TOTAL,
            total: ORDER_TOTAL,
          },
        });
      await order('NV-TEST-0001', mine.id);
      await order('NV-TEST-0002', other.id);

      const listed = await http().get('/api/customer/me/orders').set('Authorization', authorization).expect(HttpStatus.OK);
      expect(listed.body).toMatchObject({ total: 1, items: [{ orderNumber: 'NV-TEST-0001', total: '4500.00', currency: 'DZD' }] });
    });
  });

  describe('deleting the account', () => {
    it('requires the password', async () => {
      await createAccount();
      await http().delete('/api/customer/me').set('Authorization', await signIn()).send({ password: 'Wrong-Pass-000' }).expect(HttpStatus.UNAUTHORIZED);
    });

    it('anonymises the account, ends sessions, removes addresses, withdraws consent and frees the address', async () => {
      const account = await createAccount();
      const authorization = await signIn();
      await addAddress(authorization, { wilayaId: ALGIERS.id }).expect(HttpStatus.CREATED);
      await http().delete('/api/customer/me').set('Authorization', authorization).send({ password: PASSWORD }).expect(HttpStatus.NO_CONTENT);

      const after = await ctx.prisma.customerAccount.findUniqueOrThrow({ where: { id: account.id } });
      expect(after).toMatchObject({ fullName: 'Deleted', phoneE164: null, passwordHash: null, marketingEmailOptIn: false, isActive: false });
      expect(after.email).not.toBe(EMAIL);
      expect(after.deletedAt).toBeInstanceOf(Date);
      expect(await ctx.prisma.customerSession.count({ where: { revokedAt: null } })).toBe(0);
      expect(await ctx.prisma.accountAddress.count()).toBe(0);
      expect(await ctx.prisma.accountConsent.findFirst({ where: { source: 'account_deleted' } })).toMatchObject({ granted: false });
      await http().get('/api/customer/me').set('Authorization', authorization).expect(HttpStatus.UNAUTHORIZED);
      await createAccount();
    });
  });
});
