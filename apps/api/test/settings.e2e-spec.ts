import { HttpStatus } from '@nestjs/common';
import request from 'supertest';
import { SettingsService } from '../src/modules/settings/settings.service.js';
import { IntegrationCredentialService } from '../src/modules/integrations/integration-credential.service.js';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

const NEW_EXPIRY_HOURS = 48;
const NEW_CALL_ATTEMPTS = 6;
const TOO_MANY_HOURS = 100_000;
const AGREED_EXPIRY_HOURS = 72;
const AGREED_CALL_ATTEMPTS = 4;
const AGREED_CALL_LOCK_MINUTES = 10;
const AGREED_CALLBACK_REMINDER_MINUTES = 15;
const VALID_SMALL_VALUE = 5;

/** Owner-editable store settings: defaults until changed, validated, audited. */
describe('Settings (e2e)', () => {
  let ctx: TestContext;
  let settings: SettingsService;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
    settings = ctx.app.get(SettingsService);
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.storeSetting.deleteMany();
  });

  afterAll(async () => {
    await ctx.prisma.storeSetting.deleteMany();
    await resetDatabase(ctx.prisma);
    await ctx.app.close();
  });

  const staff = async (roleKey: 'owner' | 'administrator' | 'order_manager') =>
    bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey, email: `${roleKey}@nuvora.test` })));

  it('serves the defaults when nothing was changed', async () => {
    const owner = await staff('owner');
    const response = await http().get('/api/settings/confirmation').set('Authorization', owner).expect(HttpStatus.OK);
    expect(response.body).toEqual({
      namespace: 'confirmation',
      values: { expiryHours: AGREED_EXPIRY_HOURS, maxCallAttempts: AGREED_CALL_ATTEMPTS, callLockMinutes: AGREED_CALL_LOCK_MINUTES, callbackReminderMinutes: AGREED_CALLBACK_REMINDER_MINUTES },
      updatedAt: null,
    });
    expect((await settings.get('auto_confirmation')).enabled).toBe(false);
  });

  it('lists every namespace', async () => {
    const owner = await staff('owner');
    const response = await http().get('/api/settings').set('Authorization', owner).expect(HttpStatus.OK);
    expect((response.body as { namespace: string }[]).map((item) => item.namespace)).toEqual([
      'confirmation',
      'phone_verification',
      'auto_confirmation',
      'shipping',
      'reports',
      'customers',
      'privacy',
      'notifications',
    ]);
  });

  it('saves a partial change, keeps the other values and audits before/after', async () => {
    const admin = await staff('administrator');
    const response = await http()
      .put('/api/settings/confirmation')
      .set('Authorization', admin)
      .send({ expiryHours: NEW_EXPIRY_HOURS, maxCallAttempts: NEW_CALL_ATTEMPTS })
      .expect(HttpStatus.OK);
    expect(response.body.values).toMatchObject({ expiryHours: NEW_EXPIRY_HOURS, maxCallAttempts: NEW_CALL_ATTEMPTS, callLockMinutes: AGREED_CALL_LOCK_MINUTES });
    expect(response.body.updatedAt).not.toBeNull();
    expect((await settings.get('confirmation')).expiryHours).toBe(NEW_EXPIRY_HOURS);

    const audit = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'settings.updated' } });
    expect(audit).toMatchObject({
      entityType: 'settings',
      entityId: 'confirmation',
      before: { expiryHours: AGREED_EXPIRY_HOURS, maxCallAttempts: AGREED_CALL_ATTEMPTS },
      after: { expiryHours: NEW_EXPIRY_HOURS, maxCallAttempts: NEW_CALL_ATTEMPTS },
      outcome: 'success',
    });
  });

  it('a change that changes nothing writes no audit row', async () => {
    const owner = await staff('owner');
    await http().put('/api/settings/confirmation').set('Authorization', owner).send({ expiryHours: AGREED_EXPIRY_HOURS }).expect(HttpStatus.OK);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'settings.updated' } })).toBe(0);
  });

  it('refuses invalid values with one message per field and saves nothing', async () => {
    const owner = await staff('owner');
    const response = await http()
      .put('/api/settings/confirmation')
      .set('Authorization', owner)
      .send({ expiryHours: TOO_MANY_HOURS, maxCallAttempts: 'four', callLockMinutes: VALID_SMALL_VALUE })
      .expect(HttpStatus.BAD_REQUEST);
    expect(response.body.code).toBe('invalid_settings');
    expect(Object.keys(response.body.fields as Record<string, string>).toSorted()).toEqual(['expiryHours', 'maxCallAttempts']);
    expect(await ctx.prisma.storeSetting.count()).toBe(0);
  });

  it('an unknown namespace is 404', async () => {
    const owner = await staff('owner');
    await http().get('/api/settings/theme_colours').set('Authorization', owner).expect(HttpStatus.NOT_FOUND);
    await http().put('/api/settings/theme_colours').set('Authorization', owner).send({}).expect(HttpStatus.NOT_FOUND);
  });

  it('needs settings.read to read and settings.write to change', async () => {
    const orderManager = await staff('order_manager');
    await http().get('/api/settings/confirmation').set('Authorization', orderManager).expect(HttpStatus.FORBIDDEN);
    await http().put('/api/settings/confirmation').set('Authorization', orderManager).send({ expiryHours: 1 }).expect(HttpStatus.FORBIDDEN);
    await http().get('/api/settings/confirmation').expect(HttpStatus.UNAUTHORIZED);
  });

  it('SMS and WhatsApp cannot be enabled: no provider is available yet', async () => {
    const owner = await staff('owner');
    const credential = await ctx.app.get(IntegrationCredentialService).save({ provider: 'mock-full', label: 'A carrier', secrets: { token: 'x' } });
    const response = await http()
      .put('/api/settings/notifications')
      .set('Authorization', owner)
      .send({ smsEnabled: true, smsConnectionId: credential.id, whatsappEnabled: true })
      .expect(HttpStatus.BAD_REQUEST);
    expect(Object.keys(response.body.fields as Record<string, string>).toSorted()).toEqual(['smsEnabled', 'whatsappEnabled']);
  });

  it('phone verification cannot be switched on without an SMS or WhatsApp channel', async () => {
    const owner = await staff('owner');
    const response = await http().put('/api/settings/phone_verification').set('Authorization', owner).send({ mode: 'optional' }).expect(HttpStatus.BAD_REQUEST);
    expect(response.body.fields).toHaveProperty('mode');
    await http().put('/api/settings/phone_verification').set('Authorization', owner).send({ codeTtlMinutes: VALID_SMALL_VALUE }).expect(HttpStatus.OK);
  });
});
