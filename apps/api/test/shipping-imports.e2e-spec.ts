import { HttpStatus } from '@nestjs/common';
import request from 'supertest';
import { ShippingRatesService } from '../src/modules/shipping/rates/shipping-rates.service.js';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

/** Made-up codes (not official) used only here. */
const WILAYA_A_ID = 95;
const WILAYA_B_ID = 96;
const COMMUNE_A1_ID = 9501;
const COMMUNE_A2_ID = 9502;
const WILAYA_A = { id: WILAYA_A_ID, code: String(WILAYA_A_ID), nameFr: 'Test import A', nameAr: 'استيراد أ' };
const WILAYA_B = { id: WILAYA_B_ID, code: String(WILAYA_B_ID), nameFr: 'Test import B', nameAr: 'استيراد ب' };
const COMMUNE_A1 = { id: COMMUNE_A1_ID, wilayaId: WILAYA_A_ID, nameFr: 'Commune A1', nameAr: 'بلدية أ1' };
const COMMUNE_A2 = { id: COMMUNE_A2_ID, wilayaId: WILAYA_A_ID, nameFr: 'Commune A2', nameAr: 'بلدية أ2' };
const MS_PER_DAY = 86_400_000;
const OLD_DAYS = 400;
const PARCEL_GRAMS = 1000;
const MONEY_DECIMALS = 2;
const TOO_LONG = 100_000;
const LINE_5 = 5;
const LINE_6 = 6;
const LINE_4 = 4;
const THREE_ROWS = 3;
const TWO_ROWS = 2;

const COVERAGE = `wilaya_code;commune_code;home;stop_desk\n${WILAYA_A_ID};${COMMUNE_A1_ID};oui;non\n${WILAYA_A_ID};${COMMUNE_A2_ID};oui;oui\n${WILAYA_B_ID};;yes;yes\n`;
const RATES = `wilaya_code,delivery_mode,max_weight_grams,customer_fee,carrier_cost,return_cost\n${WILAYA_A_ID},home,,650,450,200\n${WILAYA_B_ID},home,,800.00,600.00,\n`;

type ImportResult = { applied: boolean; rowCount: number; errors: { line: number; field: string | null }[]; counts: { saved: number; keptOther: number; deactivated: number } | null; runId: string | null };

/** Coverage and rates from a CSV file: checked line by line, saved all or nothing, labelled as file data. */
describe('Shipping file imports (e2e)', () => {
  let ctx: TestContext;
  let manager: string;
  let connectionId: string;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await Promise.all([WILAYA_A, WILAYA_B].map((wilaya) => ctx.prisma.wilaya.upsert({ where: { id: wilaya.id }, update: {}, create: wilaya })));
    await Promise.all([COMMUNE_A1, COMMUNE_A2].map((commune) => ctx.prisma.commune.upsert({ where: { id: commune.id }, update: {}, create: commune })));
    const ems = await ctx.prisma.deliveryProvider.findUniqueOrThrow({ where: { code: 'ems_champion' } });
    connectionId = (await ctx.prisma.deliveryProviderAccount.create({ data: { providerId: ems.id, label: 'EMS (manual)', connectionMode: 'manual', status: 'connected' } })).id;
    manager = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'order_manager', email: 'orders@nuvora.test' })));
  });

  afterAll(async () => {
    await ctx.prisma.shipment.deleteMany();
    await ctx.prisma.deliveryProviderAccount.deleteMany();
    await resetDatabase(ctx.prisma);
    await ctx.prisma.commune.deleteMany({ where: { id: { in: [COMMUNE_A1_ID, COMMUNE_A2_ID] } } });
    await ctx.prisma.wilaya.deleteMany({ where: { id: { in: [WILAYA_A_ID, WILAYA_B_ID] } } });
    await ctx.app.close();
  });

  const upload = async (body: { kind: string; content: string; dryRun: boolean; fileName?: string }, status: number = HttpStatus.OK) =>
    (await http().post(`/api/shipping/connections/${connectionId}/imports`).set('Authorization', manager).send({ fileName: 'tarifs.csv', ...body }).expect(status)).body as ImportResult;
  const mappings = () => ctx.prisma.providerLocationMapping.findMany({ where: { accountId: connectionId }, orderBy: [{ wilayaId: 'asc' }, { communeId: 'asc' }] });

  it('a dry run checks the file and saves nothing', async () => {
    const result = await upload({ kind: 'coverage', content: COVERAGE, dryRun: true });
    expect(result).toMatchObject({ applied: false, rowCount: THREE_ROWS, errors: [], counts: null, runId: null });
    expect(await mappings()).toHaveLength(0);
  });

  it('a file with any error is refused as a whole, with every problem by line', async () => {
    const broken = `${COVERAGE}${WILAYA_B_ID};${COMMUNE_A1_ID};yes;yes\n99;;yes;yes\n`;
    const result = await upload({ kind: 'coverage', content: broken, dryRun: false });
    expect(result.applied).toBe(false);
    expect(result.errors.map((error) => [error.line, error.field])).toEqual([
      [LINE_5, 'commune_code'],
      [LINE_6, 'wilaya_code'],
    ]);
    expect(await mappings()).toHaveLength(0);
    const unreadable = await upload({ kind: 'coverage', content: 'wilaya_code\n"95\n', dryRun: true });
    expect(unreadable.errors).toEqual([{ line: 1, field: null, message: 'A quoted value is not closed' }]);
  });

  it('saves coverage as file data, records the import, and switches off places a new file leaves out', async () => {
    const first = await upload({ kind: 'coverage', content: COVERAGE, dryRun: false, fileName: 'couverture-ems.csv' });
    expect(first).toMatchObject({ applied: true, counts: { saved: THREE_ROWS, keptOther: 0, deactivated: 0 } });
    const saved = await mappings();
    expect(saved.map((row) => [row.communeId, row.source, row.status, row.isDeliverable, row.supportsStopDesk])).toEqual([
      [COMMUNE_A1_ID, 'provider_file', 'confirmed', true, false],
      [COMMUNE_A2_ID, 'provider_file', 'confirmed', true, true],
      [null, 'provider_file', 'confirmed', true, true],
    ]);
    expect(await ctx.prisma.shippingSyncRun.findFirstOrThrow({ where: { accountId: connectionId } })).toMatchObject({ kind: 'locations', trigger: 'file_import', status: 'succeeded', fileName: 'couverture-ems.csv' });

    const second = await upload({ kind: 'coverage', content: `wilaya_code,commune_code\n${WILAYA_A_ID},${COMMUNE_A1_ID}\n`, dryRun: false });
    expect(second.counts).toEqual({ saved: 1, keptOther: 0, deactivated: TWO_ROWS });
    expect((await mappings()).filter((row) => row.isDeliverable).map((row) => row.communeId)).toEqual([COMMUNE_A1_ID]);
  });

  it('never overwrites coverage typed by hand', async () => {
    await http().post(`/api/shipping/connections/${connectionId}/mappings`).set('Authorization', manager).send({ wilayaId: WILAYA_A_ID, communeId: COMMUNE_A1_ID, supportsStopDesk: true }).expect(HttpStatus.CREATED);
    const result = await upload({ kind: 'coverage', content: COVERAGE, dryRun: false });
    expect(result.counts).toMatchObject({ saved: TWO_ROWS, keptOther: 1 });
    expect((await mappings()).find((row) => row.communeId === COMMUNE_A1_ID)).toMatchObject({ source: 'manual', supportsStopDesk: true });
  });

  it('saves rates as file data that never go stale; rates typed by hand win', async () => {
    await http().post(`/api/shipping/connections/${connectionId}/rates`).set('Authorization', manager).send({ wilayaId: WILAYA_B_ID, deliveryMode: 'home', customerFee: '999.00', carrierCost: '700.00' }).expect(HttpStatus.CREATED);
    const result = await upload({ kind: 'rates', content: RATES, dryRun: false });
    expect(result).toMatchObject({ applied: true, counts: { saved: 1, keptOther: 1, deactivated: 0 } });
    await ctx.prisma.shippingRate.updateMany({ where: { source: 'provider_file' }, data: { syncedAt: new Date(Date.now() - OLD_DAYS * MS_PER_DAY) } });
    const usable = (wilayaId: number) => ctx.app.get(ShippingRatesService).usableRate({ connectionId, wilayaId, deliveryMode: 'home', weightGrams: PARCEL_GRAMS, now: new Date() });
    expect((await usable(WILAYA_A_ID))?.customerFee.toFixed(MONEY_DECIMALS)).toBe('650.00');
    expect((await usable(WILAYA_B_ID))?.customerFee.toFixed(MONEY_DECIMALS)).toBe('999.00');
    const listed = (await http().get(`/api/shipping/connections/${connectionId}/rates`).set('Authorization', manager).expect(HttpStatus.OK)).body as { source: string; fresh: boolean }[];
    expect(listed.find((rate) => rate.source === 'provider_file')).toMatchObject({ fresh: true });
  });

  it('refuses rates for methods the connection does not offer, line by line', async () => {
    await ctx.prisma.deliveryProviderAccount.update({ where: { id: connectionId }, data: { enabledModes: ['home'] } });
    const result = await upload({ kind: 'rates', content: `${RATES}${WILAYA_A_ID},stop_desk,,400,300,\n${WILAYA_A_ID},home,,1,1,\n`, dryRun: true });
    expect(result.errors.map((error) => [error.line, error.field])).toEqual([
      [LINE_4, 'delivery_mode'],
      [LINE_5, 'wilaya_code'],
    ]);
  });

  it('offers a template to download', async () => {
    const response = await http().get('/api/shipping/imports/templates/rates').set('Authorization', manager).expect(HttpStatus.OK);
    expect(response.headers['content-type']).toContain('text/csv');
    expect(response.text.split('\n')[0]).toBe('wilaya_code,delivery_mode,max_weight_grams,customer_fee,carrier_cost,return_cost');
  });

  it('refuses oversized files, unknown kinds, disconnected connections and staff without shipping.manage', async () => {
    await upload({ kind: 'coverage', content: 'x'.repeat(TOO_LONG), dryRun: true }, HttpStatus.BAD_REQUEST);
    await upload({ kind: 'parcels', content: COVERAGE, dryRun: true }, HttpStatus.BAD_REQUEST);
    const inventory = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'inventory_manager', email: 'stock@nuvora.test' })));
    await http().post(`/api/shipping/connections/${connectionId}/imports`).set('Authorization', inventory).send({ kind: 'coverage', fileName: 'a.csv', content: COVERAGE, dryRun: true }).expect(HttpStatus.FORBIDDEN);
    await ctx.prisma.deliveryProviderAccount.update({ where: { id: connectionId }, data: { status: 'disconnected' } });
    await upload({ kind: 'coverage', content: COVERAGE, dryRun: false }, HttpStatus.CONFLICT);
  });
});
