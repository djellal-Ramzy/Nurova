import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { CategoryNode, MediaSignature } from '@nuvora/contracts';
import { PrismaService } from '../../../database/prisma.service.js';
import { MEDIA_LIMITS, MediaStorage } from '../../media/media-storage.js';
import { CategoriesService } from './categories.service.js';

const badRequest = (code: string, message: string): BadRequestException => new BadRequestException({ message, code });

/**
 * A category's picture, shown on its shop tiles and on homepage collection
 * tiles. Same signed direct upload as product media, images only; the
 * category keeps the delivery address.
 */
@Injectable()
export class CategoryImageService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: MediaStorage,
    private readonly categories: CategoriesService,
  ) {}

  async sign(requestedBy: string): Promise<MediaSignature> {
    const signed = this.storage.signUpload('image', `category-${randomUUID()}`);
    const publicId = String(signed.params.public_id);
    await this.prisma.cloudinaryUpload.create({ data: { publicId, kind: 'image', requestedBy } });
    return { publicId, ...signed };
  }

  /** Uses an upload signed here as the category's picture, after checking the stored file. */
  async set(id: string, publicId: string): Promise<CategoryNode> {
    await this.requireCategory(id);
    const upload = await this.prisma.cloudinaryUpload.findUnique({ where: { publicId } });
    if (!upload || upload.kind !== 'image') throw badRequest('unknown_upload', 'This upload was not signed by NUVORA');
    if (upload.attachedAt) throw new ConflictException({ message: 'This upload is already attached', code: 'already_attached' });
    if (!publicId.startsWith(`${this.storage.folder}/`)) throw badRequest('foreign_folder', 'This upload is outside the NUVORA folder');
    const resource = await this.storage.lookup('image', publicId);
    if (!resource) throw badRequest('upload_missing', 'The file was not found on the media storage');
    const limits = MEDIA_LIMITS.image;
    if (!limits.formats.includes(resource.format.toLowerCase())) throw badRequest('format_not_allowed', `Allowed formats: ${limits.formats.join(', ')}`);
    if (resource.bytes > limits.maxBytes) throw badRequest('too_large', `The file exceeds ${limits.maxBytes} bytes`);

    await this.prisma.$transaction(async (tx) => {
      // Claims the upload: a second request with the same id finds it taken.
      const claimed = await tx.cloudinaryUpload.updateMany({ where: { publicId, attachedAt: null }, data: { attachedAt: new Date() } });
      if (claimed.count === 0) throw new ConflictException({ message: 'This upload is already attached', code: 'already_attached' });
      await tx.category.update({ where: { id }, data: { imageUrl: this.storage.deliveryUrl('image', publicId) } });
    });
    return this.categories.node(id);
  }

  async clear(id: string): Promise<CategoryNode> {
    await this.requireCategory(id);
    await this.prisma.category.update({ where: { id }, data: { imageUrl: null } });
    return this.categories.node(id);
  }

  private async requireCategory(id: string): Promise<void> {
    const found = await this.prisma.category.count({ where: { id } });
    if (found === 0) throw new NotFoundException('Category not found');
  }
}
