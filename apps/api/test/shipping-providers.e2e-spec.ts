import { CatalogueSyncService } from '../src/modules/shipping/catalogue-sync.service.js';
import { NO_FAMILY, PROVIDER_CATALOGUE, type CatalogueEntry } from '../src/modules/shipping/catalogue.js';
import { BlockedHostError } from '../src/modules/shipping/core/host-guard.js';
import { MANUAL_FAMILY } from '../src/modules/shipping/core/manual-provider-adapter.js';
import type { ProviderContext, ShippingProviderAdapter } from '../src/modules/shipping/core/provider-adapter.js';
import { ProviderHttpClientFactory, ProviderHttpError, type TransportRequest, type TransportResponse } from '../src/modules/shipping/core/provider-http-client.js';
import { ProviderRegistry } from '../src/modules/shipping/core/provider-registry.js';
import { MOCK_KNOWN_STATUSES, MockFamilyProvider, MockFullProvider, MockMinimalProvider } from './support/mock-providers.js';
import { describeProviderContract } from './support/provider-contract.js';
import { createTestApp, type TestContext } from './support/harness.js';

const HTTP_OK = 200;
const HTTP_UNAVAILABLE = 503;
const TEST_PROVIDER_CODES = ['test_retired', 'mock_family_a', 'mock_family_b'];
const FAMILY_HOST_A = 'https://a.mock-family.example';
const FAMILY_HOST_B = 'https://b.mock-family.example';
const SECRET_TOKEN = 'tok_live_SUPERSECRET_42';
const SECRET_QUERY = 'QUERYSECRET99';
const CUSTOMER_PHONE = '0555123456';
const ADDITIONAL_PRIORITY = 2;
const CALLS_WITH_ONE_RETRY = 2;
const PARCEL_WEIGHT_KG = 2;

let ctx: TestContext;
let registry: ProviderRegistry;
let factory: ProviderHttpClientFactory;
const transportCalls: TransportRequest[] = [];
let respond: (request: TransportRequest) => Promise<TransportResponse> = async () => ({ status: HTTP_OK, headers: {}, text: '{}' });

const full = new MockFullProvider();
const minimal = new MockMinimalProvider();
const family = new MockFamilyProvider();

const contextFor = (adapter: ShippingProviderAdapter, overrides: { baseUrl?: string | null; credentials?: Record<string, string> } = {}): ProviderContext => ({
  connectionId: '0190f1c2-7a3b-7c4d-8e5f-0123456789ab',
  credentials: overrides.credentials ?? { apiToken: 'valid-token', webhookSecret: 'whsec', apiKey: 'k', token: 't' },
  settings: {},
  baseUrl: overrides.baseUrl ?? FAMILY_HOST_A,
  http: factory.forConnection({ provider: adapter.definition.family, connectionId: '0190f1c2-7a3b-7c4d-8e5f-0123456789ab', requestsPerMinute: null }),
  now: () => new Date(),
});

beforeAll(async () => {
  ctx = await createTestApp();
  registry = ctx.app.get(ProviderRegistry);
  factory = ctx.app.get(ProviderHttpClientFactory);
  factory.useTestDoubles({
    transport: async (request) => {
      transportCalls.push(request);
      return respond(request);
    },
    sleep: async () => undefined,
  });
  [full, minimal, family].forEach((adapter) => registry.register(adapter));
});

beforeEach(async () => {
  transportCalls.length = 0;
  respond = async () => ({ status: HTTP_OK, headers: {}, text: '{}' });
  await ctx.prisma.integrationLog.deleteMany();
});

afterAll(async () => {
  await ctx.app.get(CatalogueSyncService).sync();
  await ctx.prisma.deliveryProvider.deleteMany({ where: { code: { in: TEST_PROVIDER_CODES } } });
  await ctx.prisma.integrationLog.deleteMany();
  await ctx.app.close();
});

describeProviderContract('manual', () => ({ adapter: registry.manualAdapter(), context: () => contextFor(registry.manualAdapter()), knownRawStatuses: ['created', 'handed_over', 'delivered'] }));
describeProviderContract('mock-full', () => ({ adapter: full, context: () => contextFor(full), knownRawStatuses: MOCK_KNOWN_STATUSES }));
describeProviderContract('mock-minimal', () => ({ adapter: minimal, context: () => contextFor(minimal), knownRawStatuses: MOCK_KNOWN_STATUSES }));
describeProviderContract('mock-family', () => ({ adapter: family, context: () => contextFor(family), knownRawStatuses: MOCK_KNOWN_STATUSES }));

describe('Shipping provider catalogue (e2e)', () => {
  it('seeds every catalogue entry, manual-only until its docs are reviewed', async () => {
    const rows = await ctx.prisma.deliveryProvider.findMany({ where: { code: { in: PROVIDER_CATALOGUE.map((entry) => entry.code) } } });
    expect(rows).toHaveLength(PROVIDER_CATALOGUE.length);
    rows.forEach((row) => expect(row).toMatchObject({ isSupported: true, apiFamily: NO_FAMILY, baseUrl: null }));
    expect(rows.find((row) => row.code === 'yalidine')?.catalogueStatus).toBe('docs_pending');
  });

  it('every catalogue provider can be used through a manual connection, and none through an API yet', async () => {
    const rows = await ctx.prisma.deliveryProvider.findMany({ where: { code: { in: PROVIDER_CATALOGUE.map((entry) => entry.code) } } });
    await Promise.all(
      rows.map(async (row) => {
        const manual = registry.adapterFor({ connectionMode: 'manual', provider: row });
        expect(manual?.definition.family).toBe(MANUAL_FAMILY);
        expect(await manual?.testConnection(contextFor(registry.manualAdapter()))).toEqual({ ok: true, value: { accountLabel: null } });
        expect(registry.adapterFor({ connectionMode: 'api', provider: row })).toBeNull();
      }),
    );
  });

  it('a provider that left the catalogue keeps its row, marked unsupported', async () => {
    await ctx.prisma.deliveryProvider.create({ data: { code: 'test_retired', name: 'Retired carrier', apiFamily: NO_FAMILY } });
    const result = await ctx.app.get(CatalogueSyncService).sync();
    expect(result.unsupported).toBeGreaterThanOrEqual(1);
    expect(await ctx.prisma.deliveryProvider.findUniqueOrThrow({ where: { code: 'test_retired' } })).toMatchObject({ isSupported: false });
  });

  it('a provider whose family has an adapter is marked available and routed to it', async () => {
    const entries: CatalogueEntry[] = [
      ...PROVIDER_CATALOGUE,
      { code: 'mock_family_a', name: 'Family A', priority: ADDITIONAL_PRIORITY, catalogueStatus: 'docs_reviewed', integrationMode: 'direct', apiFamily: 'mock-family', baseUrl: FAMILY_HOST_A, website: null },
    ];
    await ctx.app.get(CatalogueSyncService).sync(entries);
    const row = await ctx.prisma.deliveryProvider.findUniqueOrThrow({ where: { code: 'mock_family_a' } });
    expect(row.catalogueStatus).toBe('adapter_available');
    expect(registry.adapterFor({ connectionMode: 'api', provider: row })).toBe(family);
    expect(registry.adapterFor({ connectionMode: 'api', provider: { ...row, isSupported: false } })).toBeNull();
  });

  it('one family adapter reaches each provider at its own host', async () => {
    await family.testConnection(contextFor(family, { baseUrl: FAMILY_HOST_A }));
    await family.testConnection(contextFor(family, { baseUrl: FAMILY_HOST_B }));
    expect(transportCalls.map((call) => call.url.origin)).toEqual([FAMILY_HOST_A, FAMILY_HOST_B]);
  });

  it('refuses a second adapter for the same family', () => {
    expect(() => registry.register(new MockFullProvider())).toThrow('already registered');
  });
});

describe('Provider HTTP client (e2e)', () => {
  const client = () => factory.forConnection({ provider: 'mock-full', connectionId: '0190f1c2-7a3b-7c4d-8e5f-0123456789ab', requestsPerMinute: null });
  const unavailableThen = (finalStatus: number) => {
    const statuses = [HTTP_UNAVAILABLE, finalStatus];
    respond = async () => ({ status: statuses.shift() ?? finalStatus, headers: {}, text: '{"ok":true}' });
  };

  it('retries a safe request after a server error', async () => {
    unavailableThen(HTTP_OK);
    const response = await client().send({ method: 'GET', url: 'https://api.mock.example/status', operation: 'get_status' });
    expect(response.status).toBe(HTTP_OK);
    expect(transportCalls).toHaveLength(CALLS_WITH_ONE_RETRY);
  });

  it('never retries a request that may have created something', async () => {
    unavailableThen(HTTP_OK);
    const response = await client().send({ method: 'POST', url: 'https://api.mock.example/parcels', body: {}, operation: 'create_parcel' });
    expect(response.status).toBe(HTTP_UNAVAILABLE);
    expect(transportCalls).toHaveLength(1);
  });

  it('reports a timeout as a missing response, not a provider answer', async () => {
    respond = async () => {
      throw new ProviderHttpError('timeout', 'The provider did not answer in time');
    };
    await expect(client().send({ method: 'POST', url: 'https://api.mock.example/parcels', body: {}, operation: 'create_parcel' })).rejects.toMatchObject({ kind: 'timeout' });
    expect(transportCalls).toHaveLength(1);
  });

  it('refuses private and plain-HTTP addresses before any request leaves', async () => {
    await expect(client().send({ method: 'GET', url: 'https://169.254.169.254/latest', operation: 'probe' })).rejects.toThrow(BlockedHostError);
    await expect(client().send({ method: 'GET', url: 'http://api.mock.example', operation: 'probe' })).rejects.toThrow(BlockedHostError);
    expect(transportCalls).toHaveLength(0);
  });

  it('logs every call with credentials and personal data removed', async () => {
    respond = async () => ({ status: HTTP_OK, headers: {}, text: JSON.stringify({ tracking: 'MF-1', contact_phone: CUSTOMER_PHONE }) });
    await client().send({
      method: 'POST',
      url: `https://api.mock.example/parcels?api_key=${SECRET_QUERY}&lang=fr`,
      headers: { authorization: `Bearer ${SECRET_TOKEN}`, 'x-shop-key': SECRET_TOKEN },
      body: { apiToken: SECRET_TOKEN, firstname: 'Amina', contact_phone: CUSTOMER_PHONE, note: `call ${CUSTOMER_PHONE}`, weight: PARCEL_WEIGHT_KG },
      operation: 'create_parcel',
      secretFields: ['x-shop-key'],
    });
    const [log] = await ctx.prisma.integrationLog.findMany();
    const stored = JSON.stringify({ request: log?.request, response: log?.response, error: log?.error });
    [SECRET_TOKEN, SECRET_QUERY, CUSTOMER_PHONE, 'Amina'].forEach((secret) => expect(stored).not.toContain(secret));
    expect(log).toMatchObject({ provider: 'mock-full', operation: 'create_parcel', httpStatus: HTTP_OK, success: true });
    expect(stored).toContain('lang=fr');
    expect(stored).toContain('MF-1');
  });
});
