import { HttpStatus } from '@nestjs/common';
import request from 'supertest';
import { ProviderRegistry } from '../src/modules/shipping/core/provider-registry.js';
import { MockFullProvider } from './support/mock-providers.js';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

const MOCK_PROVIDER_CODE = 'test_mock_full';
const VALID = { apiToken: 'valid-token', webhookSecret: 'whsec_0123456789' };
const CREATED_AND_TESTED = 2;
const WRONG = { apiToken: 'wrong-token-123456', webhookSecret: 'whsec_0123456789' };

/** Settings → Shipping Providers: connections the owner controls; secrets never come back out. */
describe('Shipping connections (e2e)', () => {
  let ctx: TestContext;
  let owner: string;
  let orderManager: string;
  let mockProviderId: string;
  let yalidineId: string;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
    ctx.app.get(ProviderRegistry).register(new MockFullProvider());
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    const mock = await ctx.prisma.deliveryProvider.upsert({
      where: { code: MOCK_PROVIDER_CODE },
      update: { isSupported: true },
      create: { code: MOCK_PROVIDER_CODE, name: 'Mock carrier', apiFamily: 'mock-full', catalogueStatus: 'adapter_available' },
    });
    mockProviderId = mock.id;
    yalidineId = (await ctx.prisma.deliveryProvider.findUniqueOrThrow({ where: { code: 'yalidine' } })).id;
    owner = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'owner', email: 'owner@nuvora.test' })));
    orderManager = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'orders@nuvora.test' })));
  });

  afterAll(async () => {
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await resetDatabase(ctx.prisma);
    await ctx.prisma.deliveryProvider.deleteMany({ where: { code: MOCK_PROVIDER_CODE } });
    await ctx.app.close();
  });

  const connect = (authorization: string, body: Record<string, unknown>) => http().post('/api/shipping/connections').set('Authorization', authorization).send(body);
  const apiConnection = async (credentials: Record<string, string> = VALID) =>
    (await connect(owner, { providerId: mockProviderId, label: 'Mock API', connectionMode: 'api', credentials }).expect(HttpStatus.CREATED)).body as { id: string };
  const manualConnection = async (label = 'Yalidine (manual)') =>
    (await connect(orderManager, { providerId: yalidineId, label, connectionMode: 'manual' }).expect(HttpStatus.CREATED)).body as { id: string };

  it('lists the catalogue: manual for every provider, API only where an adapter exists', async () => {
    const response = await http().get('/api/shipping/providers').set('Authorization', orderManager).expect(HttpStatus.OK);
    const providers = response.body as { code: string; connectionModes: string[]; credentialFields: { key: string; secret: boolean }[] }[];
    expect(providers.find((provider) => provider.code === 'yalidine')).toMatchObject({ connectionModes: ['manual'], credentialFields: [] });
    expect(providers.find((provider) => provider.code === MOCK_PROVIDER_CODE)).toMatchObject({
      connectionModes: ['manual', 'api'],
      credentialFields: [
        { key: 'apiToken', secret: true },
        { key: 'webhookSecret', secret: true },
      ],
    });
    expect(providers.find((provider) => provider.code === 'test_retired')).toBeUndefined();
  });

  it('staff with shipping.manage connect a carrier manually; testing it marks it connected', async () => {
    const { id } = await manualConnection();
    const tested = await http().post(`/api/shipping/connections/${id}/test`).set('Authorization', orderManager).expect(HttpStatus.OK);
    expect(tested.body).toMatchObject({ connectionMode: 'manual', status: 'connected', enabledModes: ['home', 'stop_desk'], maskedCredentials: null });
    expect(await ctx.prisma.auditLog.count({ where: { action: { in: ['shipping.connection_created', 'shipping.connection_tested'] } } })).toBe(CREATED_AND_TESTED);
  });

  it('an API connection stores credentials encrypted and only ever shows them masked', async () => {
    const response = await connect(owner, { providerId: mockProviderId, label: 'Mock API', connectionMode: 'api', credentials: VALID }).expect(HttpStatus.CREATED);
    expect(response.body).toMatchObject({ status: 'untested', maskedCredentials: { apiToken: '••••oken', webhookSecret: '••••6789' } });
    expect(JSON.stringify(response.body)).not.toContain(VALID.apiToken);
    const stored = await ctx.prisma.deliveryProviderAccount.findUniqueOrThrow({ where: { id: (response.body as { id: string }).id }, include: { credential: true } });
    expect(stored.credential?.encryptedData).not.toContain(VALID.webhookSecret);
    const audit = await ctx.prisma.auditLog.findMany({ where: { action: 'shipping.connection_created' } });
    expect(JSON.stringify(audit.map((row) => [row.before, row.after]))).not.toContain(VALID.webhookSecret);
  });

  it('a failed test marks the connection failing; new credentials and a new test fix it', async () => {
    const { id } = await apiConnection(WRONG);
    const failed = await http().post(`/api/shipping/connections/${id}/test`).set('Authorization', owner).expect(HttpStatus.OK);
    expect(failed.body).toMatchObject({ status: 'failing', lastError: 'The provider refused the credentials' });
    const rotated = await http().post(`/api/shipping/connections/${id}/rotate-credentials`).set('Authorization', owner).send({ credentials: VALID }).expect(HttpStatus.OK);
    expect(rotated.body.status).toBe('untested');
    const passed = await http().post(`/api/shipping/connections/${id}/test`).set('Authorization', owner).expect(HttpStatus.OK);
    expect(passed.body).toMatchObject({ status: 'connected', lastError: null });
    expect(await ctx.prisma.auditLog.count({ where: { action: 'shipping.credentials_rotated' } })).toBe(1);
  });

  it('without integrations.manage: no API connections, no credentials shown, no rotation', async () => {
    await connect(orderManager, { providerId: mockProviderId, label: 'Mock API', connectionMode: 'api', credentials: VALID }).expect(HttpStatus.FORBIDDEN);
    const { id } = await apiConnection();
    const seen = await http().get(`/api/shipping/connections/${id}`).set('Authorization', orderManager).expect(HttpStatus.OK);
    expect(seen.body.maskedCredentials).toBeNull();
    await http().post(`/api/shipping/connections/${id}/rotate-credentials`).set('Authorization', orderManager).send({ credentials: VALID }).expect(HttpStatus.FORBIDDEN);
    await http().post(`/api/shipping/connections/${id}/disconnect`).set('Authorization', orderManager).expect(HttpStatus.FORBIDDEN);
  });

  it('refuses an API connection to a provider without an adapter, and bad credential fields', async () => {
    await connect(owner, { providerId: yalidineId, label: 'Yalidine API', connectionMode: 'api', credentials: VALID }).expect(HttpStatus.CONFLICT);
    const missing = await connect(owner, { providerId: mockProviderId, label: 'Mock', connectionMode: 'api', credentials: { apiToken: 'x' } }).expect(HttpStatus.BAD_REQUEST);
    expect(missing.body.fields).toHaveProperty('webhookSecret');
    const unknown = await connect(owner, { providerId: mockProviderId, label: 'Mock', connectionMode: 'api', credentials: { ...VALID, password: 'x' } }).expect(HttpStatus.BAD_REQUEST);
    expect(unknown.body.fields).toHaveProperty('password');
    await connect(orderManager, { providerId: yalidineId, label: 'Manual', connectionMode: 'manual', credentials: { apiToken: 'x' } }).expect(HttpStatus.BAD_REQUEST);
    await connect(orderManager, { providerId: yalidineId, label: 'Manual', connectionMode: 'manual', enabledModes: [] }).expect(HttpStatus.BAD_REQUEST);
  });

  it('keeps a single default connection, and a disabled one cannot be the default', async () => {
    const first = await manualConnection('First');
    const second = await manualConnection('Second');
    await http().post(`/api/shipping/connections/${first.id}/default`).set('Authorization', orderManager).expect(HttpStatus.OK);
    await http().post(`/api/shipping/connections/${second.id}/default`).set('Authorization', orderManager).expect(HttpStatus.OK);
    const list = (await http().get('/api/shipping/connections').set('Authorization', orderManager).expect(HttpStatus.OK)).body as { id: string; isDefault: boolean }[];
    expect(list.filter((connection) => connection.isDefault).map((connection) => connection.id)).toEqual([second.id]);

    const disabled = await http().patch(`/api/shipping/connections/${first.id}`).set('Authorization', orderManager).send({ enabled: false }).expect(HttpStatus.OK);
    expect(disabled.body.status).toBe('disabled');
    await http().post(`/api/shipping/connections/${first.id}/default`).set('Authorization', orderManager).expect(HttpStatus.CONFLICT);
  });

  it('disconnecting destroys the credential and keeps the connection and its shipments readable', async () => {
    const { id } = await apiConnection();
    await http().post(`/api/shipping/connections/${id}/disconnect`).set('Authorization', owner).expect(HttpStatus.OK);
    const account = await ctx.prisma.deliveryProviderAccount.findUniqueOrThrow({ where: { id }, include: { credential: true } });
    expect(account).toMatchObject({ status: 'disconnected', isDefault: false });
    expect(account.disconnectedAt).not.toBeNull();
    expect(account.credential?.encryptedData ?? '').toBe('');

    const after = await http().get(`/api/shipping/connections/${id}`).set('Authorization', owner).expect(HttpStatus.OK);
    expect(after.body).toMatchObject({ status: 'disconnected', maskedCredentials: null });
    await http().post(`/api/shipping/connections/${id}/test`).set('Authorization', owner).expect(HttpStatus.CONFLICT);
    await http().patch(`/api/shipping/connections/${id}`).set('Authorization', owner).send({ enabled: true }).expect(HttpStatus.CONFLICT);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'shipping.connection_disconnected' } })).toBe(1);
  });

  it('API delivery methods are limited to what the adapter supports', async () => {
    const { id } = await apiConnection();
    const updated = await http().patch(`/api/shipping/connections/${id}`).set('Authorization', owner).send({ enabledModes: ['home'], label: 'Home only' }).expect(HttpStatus.OK);
    expect(updated.body).toMatchObject({ enabledModes: ['home'], label: 'Home only' });
    expect(await ctx.prisma.auditLog.count({ where: { action: 'shipping.connection_updated' } })).toBe(1);
  });

  it('an unknown connection is 404', async () => {
    await http().get('/api/shipping/connections/0190f1c2-7a3b-7c4d-8e5f-0123456789ab').set('Authorization', owner).expect(HttpStatus.NOT_FOUND);
  });
});
