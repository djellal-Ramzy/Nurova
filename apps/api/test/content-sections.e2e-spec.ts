import { HttpStatus } from '@nestjs/common';
import type { AdminSection, MediaSignature, PublicHome } from '@nuvora/contracts';
import request from 'supertest';
import { FakeMediaStorage } from './support/fake-media-storage.js';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

const MS_PER_DAY = 86_400_000;
const FIRST = 0;
const SECOND = 1;
const TWO = 2;
const THREE = 3;
const IMAGE_SIZE = 800;

const text = (ar: string, extra: { fr?: string; en?: string } = {}) => ({ ar, ...extra });
const cta = { label: text('تسوق'), href: '/shop' };
const HERO = { title: text('مرحبا', { fr: 'Bonjour' }), lead: text('وصف'), primaryCta: cta };
const STEPS = {
  title: text('كيف'),
  items: [
    { title: text('أ'), body: text('ب') },
    { title: text('ج'), body: text('د') },
  ],
};
const CATEGORIES = { title: text('أقسام') };
const bannerWith = (publicId: string, mobilePublicId?: string) => ({
  title: text('عرض'),
  tone: 'spruce',
  layout: 'split',
  image: { publicId, width: IMAGE_SIZE, height: IMAGE_SIZE, alt: text('صورة') },
  ...(mobilePublicId ? { mobileImage: { publicId: mobilePublicId, width: IMAGE_SIZE, height: IMAGE_SIZE, alt: text('جوال') } } : {}),
});

/** Homepage sections: back-office CRUD, the public home read and content media signatures. */
describe('Content sections (e2e)', () => {
  let ctx: TestContext;
  let media: FakeMediaStorage;
  let writer: string;
  let reader: string;
  let outsider: string;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    media = new FakeMediaStorage();
    ctx = await createTestApp({}, {}, { media });
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    media.reset();
    writer = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'marketing_manager', email: 'writer@nuvora.test' })));
    outsider = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'inventory_manager', email: 'outsider@nuvora.test' })));
    const readerRole = await ctx.prisma.role.create({
      data: { key: 'content_reader', name: 'Content reader', permissions: { create: [{ permission: { connect: { key: 'content.read' } } }] } },
    });
    const readerUser = await createUser(ctx.prisma, { roleKey: 'inventory_manager', email: 'reader@nuvora.test' });
    await ctx.prisma.user.update({ where: { id: readerUser.id }, data: { roleId: readerRole.id } });
    reader = bearer(await login(ctx.app, readerUser));
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const create = (body: object, authorization = writer) => http().post('/api/content/sections').set('Authorization', authorization).send(body);
  const created = async (kind: string, config: object, extra: object = {}): Promise<AdminSection> =>
    (await create({ kind, config, ...extra }).expect(HttpStatus.CREATED)).body as AdminSection;
  const list = async (): Promise<AdminSection[]> => (await http().get('/api/content/sections').set('Authorization', reader).expect(HttpStatus.OK)).body as AdminSection[];
  const home = async (locale?: string): Promise<PublicHome> =>
    (await http().get(`/api/content/home${locale ? `?locale=${locale}` : ''}`).expect(HttpStatus.OK)).body as PublicHome;
  const signed = async (): Promise<string> => {
    const signature = (await http().post('/api/content/media/signatures').set('Authorization', writer).send({}).expect(HttpStatus.CREATED)).body as MediaSignature;
    media.upload(signature.publicId);
    return signature.publicId;
  };

  it('permissions: reader lists, cannot create; outsider 403', async () => {
    await created('categories', CATEGORIES);
    expect(await list()).toHaveLength(SECOND);
    await create({ kind: 'categories', config: CATEGORIES }, reader).expect(HttpStatus.FORBIDDEN);
    await http().get('/api/content/sections').set('Authorization', outsider).expect(HttpStatus.FORBIDDEN);
    await create({ kind: 'categories', config: CATEGORIES }, outsider).expect(HttpStatus.FORBIDDEN);
    await http().post('/api/content/media/signatures').set('Authorization', reader).send({}).expect(HttpStatus.FORBIDDEN);
    await http().get('/api/content/sections').expect(HttpStatus.UNAUTHORIZED);
  });

  it('creates, edits and deletes a banner', async () => {
    const publicId = await signed();
    const banner = await created('banner', bannerWith(publicId));
    expect(banner).toMatchObject({ kind: 'banner', position: FIRST, isActive: true, startsAt: null, endsAt: null });
    expect(banner.imageUrls).toEqual({ [publicId]: media.deliveryUrl('image', publicId) });

    const patched = await http()
      .patch(`/api/content/sections/${banner.id}`)
      .set('Authorization', writer)
      .send({ config: { ...bannerWith(publicId), title: text('جديد') }, isActive: false })
      .expect(HttpStatus.OK);
    expect(patched.body).toMatchObject({ id: banner.id, isActive: false, config: { title: { ar: 'جديد' } } });

    await http().delete(`/api/content/sections/${banner.id}`).set('Authorization', writer).expect(HttpStatus.NO_CONTENT);
    expect(await list()).toEqual([]);
    await http().delete(`/api/content/sections/${banner.id}`).set('Authorization', writer).expect(HttpStatus.NOT_FOUND);
  });

  it('rejects invalid config with field paths', async () => {
    const response = await create({ kind: 'hero', config: { ...HERO, title: { ar: '' } } }).expect(HttpStatus.BAD_REQUEST);
    expect(response.body.issues).toEqual(expect.arrayContaining([expect.objectContaining({ path: 'title.ar' })]));
    await create({ kind: 'nope', config: {} }).expect(HttpStatus.BAD_REQUEST);
  });

  it('rejects an end before the start', async () => {
    const now = Date.now();
    const response = await create({
      kind: 'categories',
      config: CATEGORIES,
      startsAt: new Date(now + MS_PER_DAY).toISOString(),
      endsAt: new Date(now).toISOString(),
    }).expect(HttpStatus.BAD_REQUEST);
    expect(response.body.code).toBe('invalid_schedule');
  });

  it('refuses a second hero (409 singleton_kind)', async () => {
    await created('hero', HERO);
    const response = await create({ kind: 'hero', config: HERO }).expect(HttpStatus.CONFLICT);
    expect(response.body.code).toBe('singleton_kind');
    await created('categories', CATEGORIES);
    await created('categories', CATEGORIES);
  });

  it('reorders; rejects an order missing an id', async () => {
    const a = await created('hero', HERO);
    const b = await created('categories', CATEGORIES);
    const c = await created('steps', STEPS);
    expect((await list()).map((section) => section.id)).toEqual([a.id, b.id, c.id]);

    const put = (ids: string[]) => http().put('/api/content/sections/order').set('Authorization', writer).send({ ids });
    const reordered = await put([c.id, a.id, b.id]).expect(HttpStatus.OK);
    expect((reordered.body as AdminSection[]).map((section) => [section.id, section.position])).toEqual([
      [c.id, FIRST],
      [a.id, SECOND],
      [b.id, TWO],
    ]);
    const missing = await put([c.id, a.id]).expect(HttpStatus.BAD_REQUEST);
    expect(missing.body.code).toBe('order_mismatch');
    await put([c.id, a.id, a.id]).expect(HttpStatus.BAD_REQUEST);
  });

  it('bulk import only into an empty table', async () => {
    const sections = [
      { kind: 'hero', config: HERO },
      { kind: 'categories', config: CATEGORIES },
    ];
    const bulk = (body: object) => http().post('/api/content/sections/bulk').set('Authorization', writer).send(body);
    const imported = await bulk({ sections }).expect(HttpStatus.CREATED);
    expect((imported.body as AdminSection[]).map((section) => [section.kind, section.position])).toEqual([
      ['hero', FIRST],
      ['categories', SECOND],
    ]);
    const again = await bulk({ sections }).expect(HttpStatus.CONFLICT);
    expect(again.body.code).toBe('already_configured');
  });

  it('bulk import rejects the whole batch when one section is invalid', async () => {
    const response = await http()
      .post('/api/content/sections/bulk')
      .set('Authorization', writer)
      .send({ sections: [{ kind: 'categories', config: CATEGORIES }, { kind: 'hero', config: {} }] })
      .expect(HttpStatus.BAD_REQUEST);
    expect(response.body.issues).toEqual(expect.arrayContaining([expect.objectContaining({ index: SECOND })]));
    expect(await list()).toEqual([]);
  });

  it('public home: configured false with no rows', async () => {
    expect(await home()).toEqual({ configured: false, sections: [] });
  });

  it('public home: resolves texts and images, with caching headers', async () => {
    const publicId = await signed();
    const mobile = await signed();
    await created('hero', HERO);
    const banner = await created('banner', bannerWith(publicId, mobile));
    const response = await http().get('/api/content/home?locale=fr').expect(HttpStatus.OK);
    expect(response.headers['cache-control']).toContain('max-age');
    const body = response.body as PublicHome;
    expect(body.configured).toBe(true);
    expect(body.sections[FIRST]).toMatchObject({ kind: 'hero', title: 'Bonjour', lead: 'وصف', eyebrow: null, secondaryCta: null, image: null });
    expect(body.sections[SECOND]).toEqual({
      id: banner.id,
      kind: 'banner',
      eyebrow: null,
      title: 'عرض',
      body: null,
      cta: null,
      tone: 'spruce',
      layout: 'split',
      image: { url: media.deliveryUrl('image', publicId), mobileUrl: media.deliveryUrl('image', mobile), width: IMAGE_SIZE, height: IMAGE_SIZE, alt: 'صورة' },
    });
    await http().get('/api/content/home?locale=de').expect(HttpStatus.BAD_REQUEST);
  });

  it('public home: configured false when nothing visible', async () => {
    const now = Date.now();
    await created('categories', CATEGORIES, { isActive: false });
    await created('categories', CATEGORIES, { startsAt: new Date(now - MS_PER_DAY * TWO).toISOString(), endsAt: new Date(now - MS_PER_DAY).toISOString() });
    expect(await list()).toHaveLength(TWO);
    expect(await home()).toEqual({ configured: false, sections: [] });
  });

  it('public home honours the schedule window', async () => {
    const now = Date.now();
    await created('categories', CATEGORIES, { startsAt: new Date(now + MS_PER_DAY).toISOString() });
    await created('categories', CATEGORIES, { endsAt: new Date(now - MS_PER_DAY).toISOString(), startsAt: new Date(now - MS_PER_DAY * TWO).toISOString() });
    const open = await created('categories', CATEGORIES, { startsAt: new Date(now - MS_PER_DAY).toISOString(), endsAt: new Date(now + MS_PER_DAY).toISOString() });
    expect((await home()).sections.map((section) => section.id)).toEqual([open.id]);
  });

  it('skips a row whose config no longer parses', async () => {
    const good = await created('categories', CATEGORIES);
    await ctx.prisma.homepageSection.create({ data: { kind: 'hero', config: { title: 'broken' }, position: THREE } });
    expect((await home()).sections.map((section) => section.id)).toEqual([good.id]);
  });

  it('public home: collection tiles follow the catalogue and drop hidden categories', async () => {
    const category = async (names: { ar: string; fr?: string }, extra: { parentId?: string; isActive?: boolean; imageUrl?: string } = {}) => {
      const parent = extra.parentId ? await ctx.prisma.category.findUniqueOrThrow({ where: { id: extra.parentId } }) : null;
      const translations = [
        { locale: 'ar', name: names.ar, slug: `ar-${names.ar}` },
        ...(names.fr ? [{ locale: 'fr', name: names.fr, slug: `fr-${names.fr}` }] : []),
      ];
      const row = await ctx.prisma.category.create({
        data: { parentId: extra.parentId ?? null, path: '', isActive: extra.isActive ?? true, imageUrl: extra.imageUrl ?? null, translations: { create: translations } },
      });
      return ctx.prisma.category.update({ where: { id: row.id }, data: { path: `${parent?.path ?? ''}/${row.id}` } });
    };
    const clothes = await category({ ar: 'ملابس', fr: 'vetements' }, { imageUrl: 'https://img.test/clothes.webp' });
    const hiddenParent = await category({ ar: 'مخفي' }, { isActive: false });
    const underHidden = await category({ ar: 'فرعي' }, { parentId: hiddenParent.id });
    const ownImage = await signed();
    await created('collections', {
      title: text('مجموعات'),
      items: [
        { category: clothes.id },
        { category: clothes.id, label: text('أزياء'), image: { publicId: ownImage, width: IMAGE_SIZE, height: IMAGE_SIZE, alt: text('صورة') } },
        { category: underHidden.id },
        { category: '01a250ef-0000-7000-8000-000000000000' },
      ],
    });
    await created('collections', { title: text('روابط'), items: [{ label: text('كل المتجر'), note: text('كل المنتجات'), href: '/shop' }] });
    const [tiles, links] = (await home('fr')).sections;
    expect(tiles).toMatchObject({
      kind: 'collections',
      items: [
        { source: 'category', label: 'vetements', note: null, href: '/shop/c/fr-vetements', image: { url: 'https://img.test/clothes.webp', alt: '' } },
        { source: 'category', label: 'أزياء', href: '/shop/c/fr-vetements', image: { url: media.deliveryUrl('image', ownImage), alt: 'صورة' } },
      ],
    });
    expect(tiles?.kind === 'collections' && tiles.items).toHaveLength(TWO);
    expect(links).toMatchObject({ items: [{ source: 'link', label: 'كل المتجر', note: 'كل المنتجات', href: '/shop', image: null }] });
  });

  it('lists category options for content readers, parents first', async () => {
    const parent = await ctx.prisma.category.create({ data: { path: '', position: 1, translations: { create: [{ locale: 'ar', name: 'أب', slug: 'parent' }] } } });
    await ctx.prisma.category.update({ where: { id: parent.id }, data: { path: `/${parent.id}` } });
    const child = await ctx.prisma.category.create({
      data: { parentId: parent.id, path: '', isActive: false, translations: { create: [{ locale: 'ar', name: 'ابن', slug: 'child' }, { locale: 'fr', name: 'Fils', slug: 'fils' }] } },
    });
    const options = (await http().get('/api/content/sections/category-options').set('Authorization', reader).expect(HttpStatus.OK)).body;
    expect(options).toEqual([
      { id: parent.id, depth: 0, slug: 'parent', isActive: true, imageUrl: null, name: { ar: 'أب', fr: null, en: null } },
      { id: child.id, depth: 1, slug: 'child', isActive: false, imageUrl: null, name: { ar: 'ابن', fr: 'Fils', en: null } },
    ]);
    await http().get('/api/content/sections/category-options').set('Authorization', outsider).expect(HttpStatus.FORBIDDEN);
  });

  describe('spotlights and product rows', () => {
    const DAY_OFFSET = 1;
    const TWENTY = 20;
    const FIVE = 5;
    const campaign = (slug: string, seed: { startsAt?: Date; endsAt?: Date; isActive?: boolean; appliesTo?: string; method?: string; titleFr?: string } = {}) =>
      ctx.prisma.discount.create({
        data: {
          name: slug,
          titleAr: `عرض ${slug}`,
          titleFr: seed.titleFr ?? null,
          slug: seed.appliesTo === 'order' ? null : slug,
          method: seed.method ?? 'automatic',
          valueType: 'percentage',
          value: TWENTY,
          appliesTo: seed.appliesTo ?? 'store',
          showCountdown: true,
          isActive: seed.isActive ?? true,
          startsAt: seed.startsAt ?? new Date(Date.now() - DAY_OFFSET * MS_PER_DAY),
          endsAt: seed.appliesTo === 'order' ? null : (seed.endsAt ?? new Date(Date.now() + DAY_OFFSET * MS_PER_DAY)),
        },
      });
    const category = async (names: { ar: string; fr?: string }, isActive = true) => {
      const row = await ctx.prisma.category.create({
        data: {
          path: '',
          isActive,
          translations: { create: [{ locale: 'ar', name: names.ar, slug: `ar-${names.ar}` }, ...(names.fr ? [{ locale: 'fr', name: names.fr, slug: `fr-${names.fr}` }] : [])] },
        },
      });
      return ctx.prisma.category.update({ where: { id: row.id }, data: { path: `/${row.id}` } });
    };

    it('spotlight only while its campaign is live', async () => {
      const past = new Date(Date.now() - TWO * MS_PER_DAY);
      const future = new Date(Date.now() + TWO * MS_PER_DAY);
      const live = await campaign('live', { titleFr: 'En cours' });
      const scheduled = await campaign('scheduled', { startsAt: future, endsAt: new Date(future.getTime() + MS_PER_DAY) });
      const stopped = await campaign('stopped', { isActive: false });
      const ended = await campaign('ended', { startsAt: new Date(past.getTime() - MS_PER_DAY), endsAt: past });
      const deleted = await campaign('deleted');
      const spot = async (id: string, title?: object) => created('campaign_spotlight', { campaignId: id, count: FIVE, ...(title ? { title } : {}) });
      await spot(live.id);
      await spot(scheduled.id);
      await spot(stopped.id);
      await spot(ended.id);
      await spot(deleted.id);
      await ctx.prisma.discount.update({ where: { id: deleted.id }, data: { deletedAt: new Date() } });
      const [only, ...rest] = (await home('fr')).sections;
      expect(rest).toHaveLength(FIRST);
      expect(only).toMatchObject({ kind: 'campaign_spotlight', title: 'En cours', count: FIVE, campaign: { slug: 'live', title: 'En cours', showCountdown: true } });
      await ctx.prisma.homepageSection.deleteMany();
      await spot(live.id, text('عنوان', { fr: 'Titre' }));
      expect((await home('fr')).sections[FIRST]).toMatchObject({ title: 'Titre', campaign: { slug: 'live', title: 'En cours' } });
    });

    it('spotlight must reference a choosable campaign', async () => {
      const basket = await campaign('basket', { appliesTo: 'order' });
      const response = await create({ kind: 'campaign_spotlight', config: { campaignId: basket.id } }).expect(HttpStatus.BAD_REQUEST);
      expect(response.body).toMatchObject({ code: 'invalid_section' });
      expect(response.body.issues).toEqual(expect.arrayContaining([expect.objectContaining({ path: 'campaignId' })]));
      await create({ kind: 'campaign_spotlight', config: { campaignId: '01a250ef-0000-7000-8000-000000000000' } }).expect(HttpStatus.BAD_REQUEST);
    });

    it('rail answers its source and category slug', async () => {
      const shirts = await category({ ar: 'قمصان', fr: 'chemises' });
      const first = '01a250ef-0000-7000-8000-000000000001';
      const second = '01a250ef-0000-7000-8000-000000000002';
      await created('product_rail', { title: text('قسم'), source: 'category', categoryId: shirts.id, count: FIVE, seeAll: true });
      await created('product_rail', { title: text('مختارة'), source: 'picked', productIds: [second, first], count: FIVE, seeAll: false });
      const [byCategory, picked] = (await home('fr')).sections;
      expect(byCategory).toMatchObject({ kind: 'product_rail', source: 'category', categorySlug: 'fr-chemises', productIds: [], seeAll: true });
      expect(picked).toMatchObject({ kind: 'product_rail', source: 'picked', categorySlug: null, productIds: [second, first], seeAll: false });
    });

    it('rail with a hidden category is left out', async () => {
      const shirts = await category({ ar: 'قمصان' });
      await created('categories', CATEGORIES);
      await created('product_rail', { title: text('قسم'), source: 'category', categoryId: shirts.id, count: FIVE, seeAll: true });
      expect((await home()).sections.map((section) => section.kind)).toEqual(['categories', 'product_rail']);
      await ctx.prisma.category.update({ where: { id: shirts.id }, data: { isActive: false } });
      expect((await home()).sections.map((section) => section.kind)).toEqual(['categories']);
    });

    it('option lists need content.read', async () => {
      const live = await campaign('live-one');
      await campaign('basket-one', { appliesTo: 'order' });
      await campaign('code-one', { method: 'code' });
      const usedUp = await campaign('used-up-one');
      await ctx.prisma.discount.update({ where: { id: usedUp.id }, data: { usageLimit: 1, usageCount: 1 } });
      const product = await ctx.prisma.product.create({ data: { status: 'draft', translations: { create: [{ locale: 'ar', title: 'قميص أزرق', slug: 'blue-shirt-ar' }, { locale: 'fr', title: 'Chemise bleue', slug: 'chemise-bleue' }] } } });
      await http().get('/api/content/sections/campaign-options').set('Authorization', outsider).expect(HttpStatus.FORBIDDEN);
      await http().get('/api/content/sections/product-options').set('Authorization', outsider).expect(HttpStatus.FORBIDDEN);
      const campaigns = (await http().get('/api/content/sections/campaign-options').set('Authorization', reader).expect(HttpStatus.OK)).body;
      expect(campaigns).toEqual([
        expect.objectContaining({ id: usedUp.id, slug: 'used-up-one', status: 'used_up' }),
        expect.objectContaining({ id: live.id, slug: 'live-one', status: 'live' }),
      ]);
      const found = (await http().get('/api/content/sections/product-options?q=bleue').set('Authorization', reader).expect(HttpStatus.OK)).body;
      expect(found).toEqual([{ id: product.id, title: 'قميص أزرق', slug: 'blue-shirt-ar', status: 'draft', imageUrl: null }]);
      const second = await ctx.prisma.product.create({ data: { status: 'active', translations: { create: [{ locale: 'ar', title: 'سروال', slug: 'trousers-ar' }] } } });
      const gone = await ctx.prisma.product.create({ data: { status: 'archived', translations: { create: [{ locale: 'ar', title: 'مؤرشف', slug: 'archived-ar' }] } } });
      const unknown = '00000000-0000-4000-8000-000000000000';
      const byIds = (await http().get(`/api/content/sections/product-options?ids=${second.id}&ids=${unknown}&ids=${gone.id}&ids=${product.id}&ids=${second.id}`).set('Authorization', reader).expect(HttpStatus.OK)).body;
      expect(byIds.map((option: { id: string }) => option.id)).toEqual([second.id, product.id]);
      const single = (await http().get(`/api/content/sections/product-options?ids=${product.id}`).set('Authorization', reader).expect(HttpStatus.OK)).body;
      expect(single).toHaveLength(1);
      await http().get('/api/content/sections/product-options?ids=not-a-uuid').set('Authorization', reader).expect(HttpStatus.BAD_REQUEST);
      await http().get(`/api/content/sections/product-options?ids=${product.id}`).set('Authorization', outsider).expect(HttpStatus.FORBIDDEN);
      const none = (await http().get('/api/content/sections/product-options?q=zzz').set('Authorization', reader).expect(HttpStatus.OK)).body;
      expect(none).toEqual([]);
    });
  });

  it('falls back to ar', async () => {
    await created('categories', CATEGORIES);
    expect((await home('fr')).sections[FIRST]).toMatchObject({ kind: 'categories', title: 'أقسام' });
  });

  it('marks content uploads attached; rejects an unsigned publicId', async () => {
    const publicId = await signed();
    expect(await ctx.prisma.cloudinaryUpload.findUniqueOrThrow({ where: { publicId } })).toMatchObject({ kind: 'image', attachedAt: null });
    expect(publicId.startsWith(`${media.folder}/content-`)).toBe(true);
    await created('banner', bannerWith(publicId));
    expect((await ctx.prisma.cloudinaryUpload.findUniqueOrThrow({ where: { publicId } })).attachedAt).not.toBeNull();

    const unsigned = await create({ kind: 'banner', config: bannerWith(`${media.folder}/never-signed`) }).expect(HttpStatus.BAD_REQUEST);
    expect(unsigned.body.code).toBe('unknown_upload');
    await ctx.prisma.cloudinaryUpload.create({ data: { publicId: 'other-folder/x', kind: 'image' } });
    const foreign = await create({ kind: 'banner', config: bannerWith('other-folder/x') }).expect(HttpStatus.BAD_REQUEST);
    expect(foreign.body.code).toBe('unknown_upload');
  });

  it('audit rows for create, reorder, import', async () => {
    const a = await created('hero', HERO);
    const b = await created('categories', CATEGORIES);
    await http().patch(`/api/content/sections/${a.id}`).set('Authorization', writer).send({ isActive: false }).expect(HttpStatus.OK);
    await http().put('/api/content/sections/order').set('Authorization', writer).send({ ids: [b.id, a.id] }).expect(HttpStatus.OK);
    await http().delete(`/api/content/sections/${a.id}`).set('Authorization', writer).expect(HttpStatus.NO_CONTENT);
    await http().delete(`/api/content/sections/${b.id}`).set('Authorization', writer).expect(HttpStatus.NO_CONTENT);
    await http().post('/api/content/sections/bulk').set('Authorization', writer).send({ sections: [{ kind: 'categories', config: CATEGORIES }] }).expect(HttpStatus.CREATED);

    const rows = await ctx.prisma.auditLog.findMany({ where: { entityType: 'homepage_section' }, orderBy: { createdAt: 'asc' } });
    expect(rows.map((row) => row.action)).toEqual([
      'content.section_created',
      'content.section_created',
      'content.section_updated',
      'content.sections_reordered',
      'content.section_deleted',
      'content.section_deleted',
      'content.sections_imported',
    ]);
    expect(rows[FIRST]).toMatchObject({ entityId: a.id, after: { id: a.id, kind: 'hero' } });
    expect(rows[TWO]?.after).toMatchObject({ id: a.id, changed: ['isActive'] });
    expect(rows[THREE]?.after).toMatchObject({ ids: [b.id, a.id] });
    expect(JSON.stringify(rows.map((row) => [row.before, row.after]))).not.toContain('Bonjour');
  });
});
