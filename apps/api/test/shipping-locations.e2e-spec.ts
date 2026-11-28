import { HttpStatus } from '@nestjs/common';
import type { NormalizedShipmentStatus } from '@nuvora/contracts';
import request from 'supertest';
import { IntegrationCredentialService } from '../src/modules/integrations/integration-credential.service.js';
import { OutboxWorker } from '../src/modules/outbox/outbox-worker.service.js';
import { BaseProviderAdapter, MINIMAL_CAPABILITIES, NO_OPERATIONS } from '../src/modules/shipping/core/base-provider-adapter.js';
import type { AdapterDefinition, ConnectionCheck, ProviderCapabilities, ProviderLocation, ProviderLocations, ProviderResult } from '../src/modules/shipping/core/provider-adapter.js';
import { ProviderRegistry } from '../src/modules/shipping/core/provider-registry.js';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

const ALGIERS_ID = 16;
const ORAN_ID = 31;
const BAB_EZZOUAR_ID = 1605;
const BIR_EL_DJIR_ID = 3118;
/** Mapped places in the standard answer: one by code, one by name (the third matches nothing). */
const MAPPED_PLACES = 2;

/** Shared reference rows (other suites upsert the same values). */
const ALGIERS = { id: ALGIERS_ID, code: String(ALGIERS_ID), nameFr: 'Alger', nameAr: 'الجزائر' };
const ORAN = { id: ORAN_ID, code: String(ORAN_ID), nameFr: 'Oran', nameAr: 'وهران' };
const BAB_EZZOUAR = { id: BAB_EZZOUAR_ID, wilayaId: ALGIERS.id, nameFr: 'Bab Ezzouar', nameAr: 'باب الزوار' };
const BIR_EL_DJIR = { id: BIR_EL_DJIR_ID, wilayaId: ORAN.id, nameFr: 'Bir El Djir', nameAr: 'بئر الجير' };
const PROVIDER_CODE = 'test_mock_locations';

/** Locations whose answer each test sets. */
class LocationsProvider extends BaseProviderAdapter {
  readonly definition: AdapterDefinition = { family: 'mock-locations', integrationMode: 'direct', credentialFields: [{ key: 'token', label: 'Token', secret: true, required: true }], adapterVersion: 'test', docs: null };
  next: ProviderResult<ProviderLocations> = { ok: true, value: { locations: [], stopDesks: [] } };

  getCapabilities(): ProviderCapabilities {
    return { ...MINIMAL_CAPABILITIES, operations: { ...NO_OPERATIONS, testConnection: true, getLocations: true }, locations: { stopDesks: true, usesOfficialCodes: true } };
  }

  override async testConnection(): Promise<ProviderResult<ConnectionCheck>> {
    return { ok: true, value: { accountLabel: null } };
  }

  override async getLocations(): Promise<ProviderResult<ProviderLocations>> {
    return this.next;
  }

  mapStatus(): NormalizedShipmentStatus | null {
    return null;
  }
}

const place = (overrides: Partial<ProviderLocation>): ProviderLocation => ({
  externalWilayaCode: 'W16',
  externalWilayaName: 'Alger',
  externalCommuneCode: 'C1',
  externalCommuneName: null,
  officialWilayaCode: null,
  officialCommuneCode: null,
  deliverable: true,
  supportsHome: true,
  supportsStopDesk: true,
  ...overrides,
});

const BY_CODE = place({ externalCommuneCode: 'C1605', externalCommuneName: 'Bab Ezzouar', officialWilayaCode: ALGIERS.id, officialCommuneCode: BAB_EZZOUAR.id });
const BY_NAME = place({ externalWilayaCode: 'W31', externalWilayaName: 'Oran', externalCommuneCode: 'C9', externalCommuneName: 'Bir el Djir' });
const UNKNOWN = place({ externalWilayaCode: 'W99', externalWilayaName: 'Atlantis', externalCommuneCode: 'C0', externalCommuneName: 'Nowhere' });
const DESK = { externalId: 'SD-1', name: 'Bureau Bab Ezzouar', address: null, externalWilayaCode: 'W16', externalCommuneCode: 'C1605' };

type Mapping = { id: string; commune: { id: number } | null; status: string; matchMethod: string; source: string; isDeliverable: boolean | null };

/** Carrier locations synchronised onto NUVORA's wilayas and communes: confirmed by code, suggested by name, never invented. */
describe('Shipping locations (e2e)', () => {
  let ctx: TestContext;
  let provider: LocationsProvider;
  let manager: string;
  let connectionId: string;
  let manualConnectionId: string;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
    provider = new LocationsProvider();
    ctx.app.get(ProviderRegistry).register(provider);
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await Promise.all([ALGIERS, ORAN].map((wilaya) => ctx.prisma.wilaya.upsert({ where: { id: wilaya.id }, update: {}, create: wilaya })));
    await Promise.all([BAB_EZZOUAR, BIR_EL_DJIR].map((commune) => ctx.prisma.commune.upsert({ where: { id: commune.id }, update: {}, create: commune })));
    const row = await ctx.prisma.deliveryProvider.upsert({
      where: { code: PROVIDER_CODE },
      update: { isSupported: true },
      create: { code: PROVIDER_CODE, name: 'Locations carrier', apiFamily: 'mock-locations' },
    });
    const credential = await ctx.app.get(IntegrationCredentialService).save({ provider: PROVIDER_CODE, label: 'API', secrets: { token: 't' } });
    connectionId = (await ctx.prisma.deliveryProviderAccount.create({ data: { providerId: row.id, label: 'API', connectionMode: 'api', credentialId: credential.id, status: 'connected' } })).id;
    const yalidine = await ctx.prisma.deliveryProvider.findUniqueOrThrow({ where: { code: 'yalidine' } });
    manualConnectionId = (await ctx.prisma.deliveryProviderAccount.create({ data: { providerId: yalidine.id, label: 'Manual', connectionMode: 'manual', status: 'connected' } })).id;
    manager = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'orders@nuvora.test' })));
    provider.next = { ok: true, value: { locations: [BY_CODE, BY_NAME, UNKNOWN], stopDesks: [DESK] } };
  });

  afterAll(async () => {
    await ctx.prisma.shipment.deleteMany();
    // Mappings and stop desks go with their connections (ON DELETE CASCADE).
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await resetDatabase(ctx.prisma);
    await ctx.prisma.deliveryProvider.deleteMany({ where: { code: PROVIDER_CODE } });
    // Reference rows other suites count exactly (geo): leave none behind.
    await ctx.prisma.commune.deleteMany({ where: { id: { in: [BAB_EZZOUAR.id, BIR_EL_DJIR.id] } } });
    await ctx.app.close();
  });

  const sync = async (id = connectionId) => {
    await http().post(`/api/shipping/connections/${id}/sync-locations`).set('Authorization', manager).expect(HttpStatus.ACCEPTED);
    await ctx.app.get(OutboxWorker).runDue(new Date());
  };
  const mappings = async (id = connectionId, query = '') =>
    ((await http().get(`/api/shipping/connections/${id}/mappings${query}`).set('Authorization', manager).expect(HttpStatus.OK)).body as { items: Mapping[] }).items;
  const runs = async (id = connectionId) => (await http().get(`/api/shipping/connections/${id}/sync-runs`).set('Authorization', manager).expect(HttpStatus.OK)).body as {
    lastSucceeded: { locations: { status: string; counts: Record<string, unknown> } | null };
    runs: { status: string; error: string | null }[];
  };
  const byCommune = (items: Mapping[], communeId: number) => items.find((item) => item.commune?.id === communeId);

  it('confirms official-code matches, only suggests name matches, never creates unknown places', async () => {
    await sync();
    const items = await mappings();
    expect(byCommune(items, BAB_EZZOUAR.id)).toMatchObject({ status: 'confirmed', matchMethod: 'code', source: 'provider_api', isDeliverable: true });
    expect(byCommune(items, BIR_EL_DJIR.id)).toMatchObject({ status: 'suggested', matchMethod: 'name_suggestion' });
    expect(items).toHaveLength(MAPPED_PLACES);

    const result = await runs();
    expect(result.lastSucceeded.locations).toMatchObject({ status: 'succeeded', counts: { matchedByCode: 1, suggested: 1, unmatched: 1, stopDesks: 1 } });
    expect(await ctx.prisma.adminNotification.count({ where: { type: 'shipping_unmapped_locations', entityId: connectionId } })).toBe(1);
    expect(await ctx.prisma.stopDesk.findFirstOrThrow({ where: { accountId: connectionId } })).toMatchObject({ externalId: 'SD-1', communeId: BAB_EZZOUAR.id, source: 'provider_api', isActive: true });
  });

  it('is idempotent', async () => {
    await sync();
    await sync();
    expect(await mappings()).toHaveLength(MAPPED_PLACES);
    expect(await ctx.prisma.stopDesk.count({ where: { accountId: connectionId } })).toBe(1);
  });

  it('keeps staff decisions across synchronisations', async () => {
    await sync();
    const suggested = byCommune(await mappings(), BIR_EL_DJIR.id);
    await http().patch(`/api/shipping/mappings/${suggested?.id}`).set('Authorization', manager).send({ status: 'rejected' }).expect(HttpStatus.OK);
    await sync();
    expect(byCommune(await mappings(), BIR_EL_DJIR.id)?.status).toBe('rejected');
    expect(await mappings(connectionId, '?status=rejected')).toHaveLength(1);
  });

  it('a failed synchronisation changes nothing and records why', async () => {
    await sync();
    provider.next = { ok: false, error: { kind: 'temporary', message: 'Provider unavailable' } };
    await sync();
    expect(await mappings()).toHaveLength(MAPPED_PLACES);
    expect((await runs()).runs[0]).toMatchObject({ status: 'failed', error: 'Provider unavailable' });
    expect((await runs()).lastSucceeded.locations?.status).toBe('succeeded');
  });

  it('an empty answer is treated as a failure, not as "serves nowhere"', async () => {
    await sync();
    provider.next = { ok: true, value: { locations: [], stopDesks: [] } };
    await sync();
    expect(byCommune(await mappings(), BAB_EZZOUAR.id)?.isDeliverable).toBe(true);
    expect((await runs()).runs[0]?.status).toBe('failed');
  });

  it('places missing from a complete synchronisation are switched off, never deleted', async () => {
    await sync();
    provider.next = { ok: true, value: { locations: [BY_NAME], stopDesks: [] } };
    await sync();
    expect(byCommune(await mappings(), BAB_EZZOUAR.id)?.isDeliverable).toBe(false);
    expect(await ctx.prisma.stopDesk.findFirstOrThrow({ where: { accountId: connectionId } })).toMatchObject({ isActive: false });
  });

  it('a connection without a location API is refused a sync but takes coverage by hand', async () => {
    await http().post(`/api/shipping/connections/${manualConnectionId}/sync-locations`).set('Authorization', manager).expect(HttpStatus.CONFLICT);
    const created = await http()
      .post(`/api/shipping/connections/${manualConnectionId}/mappings`)
      .set('Authorization', manager)
      .send({ wilayaId: ALGIERS.id, communeId: BAB_EZZOUAR.id, supportsHome: true, supportsStopDesk: false })
      .expect(HttpStatus.CREATED);
    expect(created.body).toMatchObject({ status: 'confirmed', matchMethod: 'manual', source: 'manual', isDeliverable: true, supportsStopDesk: false });
    await http().post(`/api/shipping/connections/${manualConnectionId}/mappings`).set('Authorization', manager).send({ wilayaId: ORAN.id, communeId: BAB_EZZOUAR.id }).expect(HttpStatus.BAD_REQUEST);
  });

  it('staff can correct where a suggestion points', async () => {
    await sync();
    const suggested = byCommune(await mappings(), BIR_EL_DJIR.id);
    const corrected = await http().patch(`/api/shipping/mappings/${suggested?.id}`).set('Authorization', manager).send({ status: 'confirmed', wilayaId: ORAN.id, communeId: null }).expect(HttpStatus.OK);
    expect(corrected.body).toMatchObject({ status: 'confirmed', matchMethod: 'manual', commune: null, wilaya: { id: ORAN.id } });
    expect(await ctx.prisma.auditLog.count({ where: { action: 'shipping.mapping_changed' } })).toBe(1);
  });

  it('reading needs shipping.read and synchronising needs shipping.manage', async () => {
    const inventory = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'inventory_manager', email: 'stock@nuvora.test' })));
    await http().get(`/api/shipping/connections/${connectionId}/mappings`).set('Authorization', inventory).expect(HttpStatus.OK);
    await http().post(`/api/shipping/connections/${connectionId}/sync-locations`).set('Authorization', inventory).expect(HttpStatus.FORBIDDEN);
  });
});
