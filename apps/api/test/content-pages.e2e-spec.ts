import { HttpStatus } from '@nestjs/common';
import type { AdminPage, AdminPageSummary, PublicPage } from '@nuvora/contracts';
import { PAGE_KEYS } from '@nuvora/validation';
import request from 'supertest';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

const PAGE_COUNT = 6;
const FIRST = 0;

const ABOUT_AR = { title: 'من نحن', body: 'نص عربي', seoTitle: 'عنوان', seoDescription: 'وصف' };
const ABOUT_FR = { title: 'À propos', body: 'Texte français' };

/** The static pages of the store: content.read to look, content.write to change, public once published. */
describe('Content pages (e2e)', () => {
  let ctx: TestContext;
  let writer: string;
  let reader: string;
  let outsider: string;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    // marketing_manager holds content.read and content.write; inventory_manager holds neither.
    const marketing = await createUser(ctx.prisma, { roleKey: 'marketing_manager', email: 'writer@nuvora.test' });
    writer = bearer(await login(ctx.app, marketing));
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

  const put = (key: string, body: object, authorization = writer) => http().put(`/api/content/pages/${key}`).set('Authorization', authorization).send(body);

  it('lists the six pages with default status', async () => {
    const response = await http().get('/api/content/pages').set('Authorization', reader).expect(HttpStatus.OK);
    const pages = response.body as AdminPageSummary[];
    expect(pages.map((page) => page.key)).toEqual([...PAGE_KEYS]);
    expect(pages).toHaveLength(PAGE_COUNT);
    expect(pages[FIRST]).toEqual({ key: 'about', isActive: false, locales: [], updatedAt: null });

    const one = await http().get('/api/content/pages/faq').set('Authorization', reader).expect(HttpStatus.OK);
    expect(one.body).toEqual({ key: 'faq', isActive: false, translations: {}, updatedAt: null });
    const unknown = await http().get('/api/content/pages/nope').set('Authorization', reader).expect(HttpStatus.NOT_FOUND);
    expect(unknown.body.code).toBe('unknown_page');
  });

  it('outsider gets 403; reader cannot PUT (403)', async () => {
    await http().get('/api/content/pages').set('Authorization', outsider).expect(HttpStatus.FORBIDDEN);
    await http().get('/api/content/pages/about').set('Authorization', outsider).expect(HttpStatus.FORBIDDEN);
    await put('about', { isActive: false, translations: {} }, outsider).expect(HttpStatus.FORBIDDEN);
    await put('about', { isActive: false, translations: {} }, reader).expect(HttpStatus.FORBIDDEN);
    await http().get('/api/content/pages').expect(HttpStatus.UNAUTHORIZED);
  });

  it('saves and publishes ar+fr, then serves the requested language', async () => {
    const saved = await put('about', { isActive: true, translations: { ar: ABOUT_AR, fr: ABOUT_FR } }).expect(HttpStatus.OK);
    const page = saved.body as AdminPage;
    expect(page).toMatchObject({ key: 'about', isActive: true, translations: { ar: ABOUT_AR, fr: ABOUT_FR } });
    expect(page.updatedAt).not.toBeNull();
    expect(page.translations.fr).not.toHaveProperty('slug');

    const rows = await ctx.prisma.pageTranslation.findMany({ orderBy: { locale: 'asc' } });
    expect(rows.map((row) => [row.locale, row.slug])).toEqual([
      ['ar', 'about'],
      ['fr', 'about'],
    ]);

    const fr = await http().get('/api/content/pages/about/public?locale=fr').expect(HttpStatus.OK);
    expect(fr.headers['cache-control']).toContain('max-age');
    const body = fr.body as PublicPage;
    expect(body).toMatchObject({ key: 'about', locale: 'fr', title: 'À propos', body: 'Texte français', seoTitle: null, seoDescription: null });
    expect(body).not.toHaveProperty('slug');
    const ar = await http().get('/api/content/pages/about/public').expect(HttpStatus.OK);
    expect(ar.body).toMatchObject({ locale: 'ar', title: 'من نحن', seoTitle: 'عنوان' });

    const list = await http().get('/api/content/pages').set('Authorization', reader).expect(HttpStatus.OK);
    expect((list.body as AdminPageSummary[])[FIRST]).toMatchObject({ key: 'about', isActive: true, locales: ['ar', 'fr'] });
  });

  it('refuses to publish without Arabic', async () => {
    const response = await put('about', { isActive: true, translations: { fr: ABOUT_FR } }).expect(HttpStatus.BAD_REQUEST);
    expect(response.body.code).toBe('arabic_required');
    expect(await ctx.prisma.page.count()).toBe(FIRST);
    // A draft without Arabic is fine.
    await put('about', { isActive: false, translations: { fr: ABOUT_FR } }).expect(HttpStatus.OK);
  });

  it('validates the body and rejects an unknown page key', async () => {
    await put('nope', { isActive: false, translations: {} }).expect(HttpStatus.NOT_FOUND);
    await put('about', { isActive: false, translations: { ar: { title: '', body: 'x' } } }).expect(HttpStatus.BAD_REQUEST);
    await put('about', { isActive: false, translations: { ar: { title: 'x'.repeat(121), body: 'x' } } }).expect(HttpStatus.BAD_REQUEST);
    await put('about', { isActive: false }).expect(HttpStatus.BAD_REQUEST);
  });

  it('public 404 for unpublished page, for missing locale, for unknown key', async () => {
    await put('about', { isActive: false, translations: { ar: ABOUT_AR } }).expect(HttpStatus.OK);
    await http().get('/api/content/pages/about/public').expect(HttpStatus.NOT_FOUND);
    await http().get('/api/content/pages/faq/public').expect(HttpStatus.NOT_FOUND);

    await put('about', { isActive: true, translations: { ar: ABOUT_AR } }).expect(HttpStatus.OK);
    await http().get('/api/content/pages/about/public').expect(HttpStatus.OK);
    // No English text: the public page does not fall back to another language.
    await http().get('/api/content/pages/about/public?locale=en').expect(HttpStatus.NOT_FOUND);
    await http().get('/api/content/pages/nope/public').expect(HttpStatus.NOT_FOUND);
  });

  it('PUT removes a locale omitted from the body', async () => {
    await put('about', { isActive: true, translations: { ar: ABOUT_AR, fr: ABOUT_FR } }).expect(HttpStatus.OK);
    const replaced = await put('about', { isActive: true, translations: { ar: ABOUT_AR } }).expect(HttpStatus.OK);
    expect((replaced.body as AdminPage).translations.fr).toBeUndefined();
    expect(await ctx.prisma.pageTranslation.count()).toBe(1);
    await http().get('/api/content/pages/about/public?locale=fr').expect(HttpStatus.NOT_FOUND);
  });

  it('writes an audit row content.page_updated', async () => {
    await put('about', { isActive: true, translations: { ar: ABOUT_AR, fr: ABOUT_FR } }).expect(HttpStatus.OK);
    const audit = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'content.page_updated' } });
    expect(audit).toMatchObject({
      entityType: 'page',
      entityId: 'about',
      outcome: 'success',
      after: { key: 'about', locales: ['ar', 'fr'], isActive: true },
    });
    expect(audit.actorId).not.toBeNull();
  });
});
