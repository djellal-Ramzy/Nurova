import { HttpStatus } from '@nestjs/common';
import type { AdminProduct, CategoryNode, MediaSignature } from '@nuvora/contracts';
import request from 'supertest';
import { MediaCleanupService } from '../src/modules/media/media-cleanup.service.js';
import { DisabledMediaStorage, MEDIA_LIMITS } from '../src/modules/media/media-storage.js';
import { FakeMediaStorage } from './support/fake-media-storage.js';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

const MS_PER_HOUR = 3_600_000;
const ORPHAN_AGE_HOURS = 25;
const RECENT_AGE_HOURS = 2;
const VIDEO_SECONDS = 8.5;
const GALLERY_SIZE = 3;
const UPLOADS_KEPT = 2;

/** Product images and videos: signed direct uploads, verified before they are attached. */
describe('Catalogue media (e2e)', () => {
  let ctx: TestContext;
  let media: FakeMediaStorage;
  let writer: string;
  let product: AdminProduct;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    media = new FakeMediaStorage();
    ctx = await createTestApp({}, {}, { media });
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    media.reset();
    writer = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'inventory_manager', email: 'writer@nuvora.test' })));
    product = (await http().post('/api/products').set('Authorization', writer).send({ translations: { ar: { title: 'قميص', slug: 'chemise' } } }).expect(HttpStatus.CREATED))
      .body as AdminProduct;
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const sign = async (kind: 'image' | 'video' = 'image'): Promise<MediaSignature> =>
    (await http().post('/api/media/signatures').set('Authorization', writer).send({ kind }).expect(HttpStatus.CREATED)).body as MediaSignature;

  const attach = (publicId: string, productId = product.id) =>
    http().post(`/api/products/${productId}/media`).set('Authorization', writer).send({ publicId });

  /** Signs, "uploads" to the fake, attaches; returns the product after the attach. */
  const uploadImage = async (): Promise<AdminProduct> => {
    const signed = await sign();
    media.upload(signed.publicId);
    return (await attach(signed.publicId).expect(HttpStatus.CREATED)).body as AdminProduct;
  };

  it('signs an upload into our folder and records it', async () => {
    const signed = await sign('video');
    expect(signed.publicId.startsWith(`${media.folder}/`)).toBe(true);
    expect(signed).toMatchObject({ resourceType: 'video', maxBytes: MEDIA_LIMITS.video.maxBytes, params: { public_id: signed.publicId } });
    expect(await ctx.prisma.cloudinaryUpload.findUniqueOrThrow({ where: { publicId: signed.publicId } })).toMatchObject({ kind: 'video', attachedAt: null });
  });

  it('attaches a verified upload once, with what the provider reports', async () => {
    const signed = await sign('video');
    media.upload(signed.publicId, { kind: 'video', format: 'mp4', durationSeconds: VIDEO_SECONDS });
    const attached = (await attach(signed.publicId).expect(HttpStatus.CREATED)).body as AdminProduct;
    expect(attached.media).toMatchObject([{ kind: 'video', publicId: signed.publicId, format: 'mp4', durationSeconds: VIDEO_SECONDS, position: 0 }]);
    expect(attached.media[0].urls.poster).not.toBeNull();

    const again = await attach(signed.publicId).expect(HttpStatus.CONFLICT);
    expect(again.body.code).toBe('already_attached');
  });

  it('refuses what it did not sign, outside our folder, missing, of a wrong format or too big', async () => {
    media.upload(`${media.folder}/never-signed`);
    expect((await attach(`${media.folder}/never-signed`).expect(HttpStatus.BAD_REQUEST)).body.code).toBe('unknown_upload');

    await ctx.prisma.cloudinaryUpload.create({ data: { publicId: 'someone-else/file', kind: 'image' } });
    media.upload('someone-else/file');
    expect((await attach('someone-else/file').expect(HttpStatus.BAD_REQUEST)).body.code).toBe('foreign_folder');

    const missing = await sign();
    expect((await attach(missing.publicId).expect(HttpStatus.BAD_REQUEST)).body.code).toBe('upload_missing');

    const gif = await sign();
    media.upload(gif.publicId, { format: 'gif' });
    expect((await attach(gif.publicId).expect(HttpStatus.BAD_REQUEST)).body.code).toBe('format_not_allowed');

    const huge = await sign();
    media.upload(huge.publicId, { bytes: MEDIA_LIMITS.image.maxBytes + 1 });
    expect((await attach(huge.publicId).expect(HttpStatus.BAD_REQUEST)).body.code).toBe('too_large');
    expect(await ctx.prisma.productMedia.count()).toBe(0);
  });

  it('reorders the gallery, features one and edits alt texts', async () => {
    await uploadImage();
    await uploadImage();
    const third = await uploadImage();
    const ids = third.media.map((item) => item.id);
    expect(ids).toHaveLength(GALLERY_SIZE);

    const reversed = await http().patch(`/api/products/${product.id}/media/order`).set('Authorization', writer).send({ ids: ids.toReversed() }).expect(HttpStatus.OK);
    expect(reversed.body.media.map((item: { id: string }) => item.id)).toEqual(ids.toReversed());
    await http().patch(`/api/products/${product.id}/media/order`).set('Authorization', writer).send({ ids: ids.slice(1) }).expect(HttpStatus.BAD_REQUEST);

    const featured = await http().patch(`/api/media/${ids[1]}`).set('Authorization', writer).send({ featured: true, altAr: 'قميص أزرق', altFr: 'Chemise bleue' }).expect(HttpStatus.OK);
    expect(featured.body.media[0]).toMatchObject({ id: ids[1], position: 0, altAr: 'قميص أزرق', altFr: 'Chemise bleue', altEn: null });
  });

  it('a variant can show one of the product images; deleting the image clears it', async () => {
    const withImage = await uploadImage();
    const [image] = withImage.media;
    const variantId = withImage.variants[0].id;
    await http().patch(`/api/variants/${variantId}`).set('Authorization', writer).send({ imageId: image.id }).expect(HttpStatus.OK);
    await http().delete(`/api/media/${image.id}`).set('Authorization', writer).expect(HttpStatus.NO_CONTENT);
    expect((await ctx.prisma.productVariant.findUniqueOrThrow({ where: { id: variantId } })).imageId).toBeNull();
    expect(media.destroyed).toEqual([image.publicId]);
  });

  it('keeps the file while another media row still uses it', async () => {
    const withImage = await uploadImage();
    const [image] = withImage.media;
    const row = await ctx.prisma.productMedia.findUniqueOrThrow({ where: { id: image.id } });
    const copy = await ctx.prisma.productMedia.create({ data: { productId: product.id, kind: 'image', storage: 'cloudinary', storageKey: row.storageKey, url: row.url, position: 1 } });
    await http().delete(`/api/media/${image.id}`).set('Authorization', writer).expect(HttpStatus.NO_CONTENT);
    expect(media.destroyed).toEqual([]);
    await http().delete(`/api/media/${copy.id}`).set('Authorization', writer).expect(HttpStatus.NO_CONTENT);
    expect(media.destroyed).toEqual([image.publicId]);
  });

  it('purges uploads never attached after 24 hours, and only those', async () => {
    const now = new Date();
    const hoursAgo = (hours: number) => new Date(now.getTime() - hours * MS_PER_HOUR);
    const old = await sign();
    const recent = await sign();
    media.upload(old.publicId);
    media.upload(recent.publicId);
    await ctx.prisma.cloudinaryUpload.update({ where: { publicId: old.publicId }, data: { createdAt: hoursAgo(ORPHAN_AGE_HOURS) } });
    await ctx.prisma.cloudinaryUpload.update({ where: { publicId: recent.publicId }, data: { createdAt: hoursAgo(RECENT_AGE_HOURS) } });
    const attached = await uploadImage();
    await ctx.prisma.cloudinaryUpload.update({ where: { publicId: attached.media[0].publicId }, data: { createdAt: hoursAgo(ORPHAN_AGE_HOURS) } });

    expect(await ctx.app.get(MediaCleanupService).purgeOrphans(now)).toBe(1);
    expect(media.destroyed).toEqual([old.publicId]);
    // The recent upload and the attached one stay.
    expect(await ctx.prisma.cloudinaryUpload.count()).toBe(UPLOADS_KEPT);
  });

  it('needs products.write', async () => {
    const reader = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'marketing_manager', email: 'reader@nuvora.test' })));
    await http().post('/api/media/signatures').set('Authorization', reader).send({ kind: 'image' }).expect(HttpStatus.FORBIDDEN);
  });

  describe('without Cloudinary settings', () => {
    let disabled: TestContext;

    beforeAll(async () => {
      disabled = await createTestApp({}, {}, { media: new DisabledMediaStorage() });
    });

    afterAll(async () => {
      await disabled.app.close();
    });

    it('answers 503 to uploads', async () => {
      const authorization = bearer(await login(disabled.app, await createUser(disabled.prisma, { roleKey: 'inventory_manager', email: 'off@nuvora.test' })));
      const refused = await request(disabled.app.getHttpServer()).post('/api/media/signatures').set('Authorization', authorization).send({ kind: 'image' }).expect(HttpStatus.SERVICE_UNAVAILABLE);
      expect(refused.body.code).toBe('media_storage_disabled');
    });
  });
  it('sets, replaces and clears a category picture from a verified upload', async () => {
    const category = (await http().post('/api/categories').set('Authorization', writer).send({ translations: { ar: { name: 'ملابس', slug: 'clothes' } } }).expect(HttpStatus.CREATED))
      .body as CategoryNode;
    const signCategory = async (): Promise<MediaSignature> =>
      (await http().post('/api/categories/media/signatures').set('Authorization', writer).send({}).expect(HttpStatus.CREATED)).body as MediaSignature;
    const imagePath = `/api/categories/${category.id}/image`;
    const setImage = (publicId: string) => http().put(imagePath).set('Authorization', writer).send({ publicId });

    const first = await signCategory();
    expect(first.publicId.startsWith(`${media.folder}/category-`)).toBe(true);
    expect((await setImage(first.publicId).expect(HttpStatus.BAD_REQUEST)).body.code).toBe('upload_missing');
    media.upload(first.publicId);
    const withImage = (await setImage(first.publicId).expect(HttpStatus.OK)).body as CategoryNode;
    expect(withImage.imageUrl).toBe(media.deliveryUrl('image', first.publicId));
    expect((await setImage(first.publicId).expect(HttpStatus.CONFLICT)).body.code).toBe('already_attached');
    expect((await setImage(`${media.folder}/never-signed`).expect(HttpStatus.BAD_REQUEST)).body.code).toBe('unknown_upload');

    const second = await signCategory();
    media.upload(second.publicId, { format: 'gif' });
    expect((await setImage(second.publicId).expect(HttpStatus.BAD_REQUEST)).body.code).toBe('format_not_allowed');

    const cleared = (await http().delete(imagePath).set('Authorization', writer).expect(HttpStatus.OK)).body as CategoryNode;
    expect(cleared.imageUrl).toBeNull();
    const reader = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'marketing_manager', email: 'reader@nuvora.test' })));
    await http().post('/api/categories/media/signatures').set('Authorization', reader).send({}).expect(HttpStatus.FORBIDDEN);
  });
});
