import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { AdminProduct, MediaSignature } from '@nuvora/contracts';
import type { Prisma } from '@nuvora/database';
import { PrismaService } from '../../../database/prisma.service.js';
import { MediaCleanupService } from '../../media/media-cleanup.service.js';
import { MEDIA_LIMITS, MediaStorage, type MediaKind } from '../../media/media-storage.js';
import { ProductsService } from '../products/products.service.js';
import type { UpdateMediaDto } from './product-media.dto.js';

type Tx = Prisma.TransactionClient;

const CLOUDINARY = 'cloudinary';
const TRANSACTION_TIMEOUT_MS = 10_000;

const badRequest = (code: string, message: string): BadRequestException => new BadRequestException({ message, code });

const toKind = (value: string): MediaKind => (value === 'video' ? 'video' : 'image');

/** Moves `id` to `position` within `ids`, keeping the others in order. */
const moveTo = (ids: readonly string[], id: string, position: number): string[] => {
  const others = ids.filter((candidate) => candidate !== id);
  return [...others.slice(0, position), id, ...others.slice(position)];
};

/**
 * Product media. The browser uploads straight to Cloudinary with a
 * signature from here; attaching then checks the upload against what was
 * signed and what Cloudinary reports, so nothing unsigned, foreign, of a
 * wrong format or oversized ever reaches a product.
 */
@Injectable()
export class ProductMediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: MediaStorage,
    private readonly cleanup: MediaCleanupService,
    private readonly products: ProductsService,
  ) {}

  async sign(kind: MediaKind, requestedBy: string): Promise<MediaSignature> {
    const signed = this.storage.signUpload(kind, randomUUID());
    const publicId = String(signed.params.public_id);
    await this.prisma.cloudinaryUpload.create({ data: { publicId, kind, requestedBy } });
    return { publicId, ...signed };
  }

  async attach(productId: string, publicId: string): Promise<AdminProduct> {
    await this.requireProduct(this.prisma, productId);
    const upload = await this.prisma.cloudinaryUpload.findUnique({ where: { publicId } });
    if (!upload) throw badRequest('unknown_upload', 'This upload was not signed by NUVORA');
    if (upload.attachedAt) throw new ConflictException({ message: 'This upload is already attached', code: 'already_attached' });
    if (!publicId.startsWith(`${this.storage.folder}/`)) throw badRequest('foreign_folder', 'This upload is outside the NUVORA folder');
    const kind = toKind(upload.kind);
    const resource = await this.storage.lookup(kind, publicId);
    if (!resource) throw badRequest('upload_missing', 'The file was not found on the media storage');
    const limits = MEDIA_LIMITS[kind];
    if (!limits.formats.includes(resource.format.toLowerCase())) throw badRequest('format_not_allowed', `Allowed formats: ${limits.formats.join(', ')}`);
    if (resource.bytes > limits.maxBytes) throw badRequest('too_large', `The file exceeds ${limits.maxBytes} bytes`);

    await this.prisma.$transaction(
      async (tx) => {
        // Claims the upload: a concurrent attach of the same id finds it taken.
        const claimed = await tx.cloudinaryUpload.updateMany({ where: { publicId, attachedAt: null }, data: { attachedAt: new Date() } });
        if (claimed.count === 0) throw new ConflictException({ message: 'This upload is already attached', code: 'already_attached' });
        const position = await tx.productMedia.count({ where: { productId } });
        await tx.productMedia.create({
          data: {
            productId,
            kind,
            storage: CLOUDINARY,
            storageKey: publicId,
            url: this.storage.deliveryUrl(kind, publicId),
            format: resource.format,
            width: resource.width,
            height: resource.height,
            bytes: resource.bytes,
            durationSeconds: resource.durationSeconds,
            position,
          },
        });
        await this.touch(tx, productId);
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
    return this.products.get(productId);
  }

  /** `ids` must list every media of the product exactly once. */
  async reorder(productId: string, ids: readonly string[]): Promise<AdminProduct> {
    await this.prisma.$transaction(
      async (tx) => {
        await this.requireProduct(tx, productId);
        const current = await tx.productMedia.findMany({ where: { productId }, select: { id: true } });
        const isPermutation = ids.length === current.length && new Set(ids).size === ids.length && current.every((media) => ids.includes(media.id));
        if (!isPermutation) throw badRequest('media_order_mismatch', 'List every media of the product exactly once');
        await this.writeOrder(tx, ids);
        await this.touch(tx, productId);
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
    return this.products.get(productId);
  }

  async update(id: string, input: UpdateMediaDto): Promise<AdminProduct> {
    const productId = await this.prisma.$transaction(
      async (tx) => {
        const media = await this.requireMedia(tx, id);
        await tx.productMedia.update({ where: { id }, data: { altAr: input.altAr, altFr: input.altFr, altEn: input.altEn } });
        if (input.featured) {
          const siblings = await tx.productMedia.findMany({
            where: { productId: media.productId },
            orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
            select: { id: true },
          });
          await this.writeOrder(
            tx,
            moveTo(
              siblings.map((sibling) => sibling.id),
              id,
              0,
            ),
          );
        }
        await this.touch(tx, media.productId);
        return media.productId;
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
    return this.products.get(productId);
  }

  /** Deletes the row (variants showing it lose their image); the file goes only when nothing else uses it. */
  async remove(id: string): Promise<void> {
    const media = await this.prisma.$transaction(
      async (tx) => {
        const found = await this.requireMedia(tx, id);
        await tx.productMedia.delete({ where: { id } });
        const remaining = await tx.productMedia.findMany({
          where: { productId: found.productId },
          orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
          select: { id: true },
        });
        await this.writeOrder(
          tx,
          remaining.map((row) => row.id),
        );
        await this.touch(tx, found.productId);
        return found;
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
    if (media.storage !== CLOUDINARY) return;
    // Back to "unattached": if the destroy fails now, the orphan purge retries it.
    await this.prisma.cloudinaryUpload.updateMany({ where: { publicId: media.storageKey }, data: { attachedAt: null } });
    await this.cleanup.release(media.storageKey, toKind(media.kind));
  }

  private async writeOrder(tx: Tx, ids: readonly string[]): Promise<void> {
    await Promise.all(ids.map((mediaId, position) => tx.productMedia.update({ where: { id: mediaId }, data: { position } })));
  }

  private async touch(tx: Tx, productId: string): Promise<void> {
    await tx.product.update({ where: { id: productId }, data: { updatedAt: new Date() } });
  }

  private async requireProduct(client: Tx, productId: string): Promise<void> {
    const product = await client.product.findFirst({ where: { id: productId, deletedAt: null }, select: { id: true } });
    if (!product) throw new NotFoundException('Product not found');
  }

  private async requireMedia(client: Tx, id: string) {
    const media = await client.productMedia.findFirst({
      where: { id, product: { deletedAt: null } },
      select: { productId: true, storage: true, storageKey: true, kind: true },
    });
    if (!media) throw new NotFoundException('Media not found');
    return media;
  }
}
