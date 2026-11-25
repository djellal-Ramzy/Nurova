import { HttpStatus } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, type TestContext } from './support/harness.js';

/** Official wilaya codes and an ONS commune code; 98 is a made-up inactive wilaya for the test. */
const ALGIERS_CODE = 16;
const ORAN_CODE = 31;
const CLOSED_CODE = 98;
const BAB_EZZOUAR_CODE = 1610;
const ALGIERS = { id: ALGIERS_CODE, code: '16', nameFr: 'Alger', nameAr: 'الجزائر' };
const ORAN = { id: ORAN_CODE, code: '31', nameFr: 'Oran', nameAr: 'وهران' };
const CLOSED = { id: CLOSED_CODE, code: '98', nameFr: 'Fermée', nameAr: 'مغلقة', isActive: false };
const BAB_EZZOUAR = { id: BAB_EZZOUAR_CODE, wilayaId: ALGIERS.id, nameFr: 'Bab Ezzouar', nameAr: 'باب الزوار' };

/** Reference lists for address forms: public, read-only, straight from the reference tables. */
describe('Geography (e2e)', () => {
  let ctx: TestContext;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
    await Promise.all(
      [ALGIERS, ORAN, CLOSED].map((wilaya) => ctx.prisma.wilaya.upsert({ where: { id: wilaya.id }, update: wilaya, create: wilaya })),
    );
    await ctx.prisma.commune.upsert({ where: { id: BAB_EZZOUAR.id }, update: {}, create: BAB_EZZOUAR });
  });

  afterAll(async () => {
    await ctx.prisma.commune.deleteMany({ where: { id: BAB_EZZOUAR.id } });
    await ctx.prisma.wilaya.deleteMany({ where: { id: CLOSED.id } });
    await ctx.app.close();
  });

  it('lists active wilayas by code, without signing in', async () => {
    const response = await http().get('/api/geo/wilayas').expect(HttpStatus.OK);
    const ids = (response.body as Array<{ id: number }>).map((wilaya) => wilaya.id);
    expect(ids).toEqual(expect.arrayContaining([ALGIERS.id, ORAN.id]));
    expect(ids).not.toContain(CLOSED.id);
    expect(response.body).toContainEqual({ id: ALGIERS.id, code: '16', nameFr: 'Alger', nameAr: 'الجزائر' });
  });

  it('lists the communes of one wilaya', async () => {
    const response = await http().get(`/api/geo/wilayas/${ALGIERS.id}/communes`).expect(HttpStatus.OK);
    expect(response.body).toContainEqual({ id: BAB_EZZOUAR.id, nameFr: 'Bab Ezzouar', nameAr: 'باب الزوار' });
    expect((await http().get(`/api/geo/wilayas/${ORAN.id}/communes`).expect(HttpStatus.OK)).body).toEqual([]);
  });
});
