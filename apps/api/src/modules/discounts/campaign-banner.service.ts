import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { CampaignDetail, MediaSignature } from '@nuvora/contracts';
import { PrismaService } from '../../database/prisma.service.js';
import { MEDIA_LIMITS, MediaStorage } from '../media/media-storage.js';
import { DiscountLookupService } from './discount-lookup.service.js';
import { DiscountsAdminService, type Actor } from './discounts-admin.service.js';

const badRequest = (code: string, message: string): BadRequestException => new BadRequestException({ message, code });

/**
 * A campaign's banner, shown at the top of its offers page. Same signed
 * direct upload as category pictures, images only; the campaign keeps the
 * delivery address and the public id.
 */
@Injectable()
export class CampaignBannerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: MediaStorage,
    private readonly discounts: DiscountsAdminService,
    private readonly lookup: DiscountLookupService,
  ) {}

  async sign(requestedBy: string): Promise<MediaSignature> {
    const signed = this.storage.signUpload('image', `campaign-${randomUUID()}`);
    const publicId = String(signed.params.public_id);
    await this.prisma.cloudinaryUpload.create({ data: { publicId, kind: 'image', requestedBy } });
    return { publicId, ...signed };
  }

  /** Uses an upload signed here as the campaign banner, after checking the stored file. */
  async set(id: string, publicId: string, actor: Actor): Promise<CampaignDetail> {
    await this.requireCampaign(id);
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
      await tx.discount.update({ where: { id }, data: { bannerPublicId: publicId, bannerUrl: this.storage.deliveryUrl('image', publicId) } });
    });
    return this.changed(id, actor, publicId);
  }

  async clear(id: string, actor: Actor): Promise<CampaignDetail> {
    await this.requireCampaign(id);
    await this.prisma.discount.update({ where: { id }, data: { bannerPublicId: null, bannerUrl: null } });
    return this.changed(id, actor, null);
  }

  private async changed(id: string, actor: Actor, publicId: string | null): Promise<CampaignDetail> {
    this.lookup.forget();
    await this.discounts.recordChange('discount.banner_changed', id, actor, { after: { bannerPublicId: publicId } });
    return (await this.discounts.detail(id)) as CampaignDetail;
  }

  private async requireCampaign(id: string): Promise<void> {
    const row = await this.discounts.require(id);
    if (row.appliesTo === 'order') throw new ConflictException({ message: 'Only campaigns have a banner', code: 'not_campaign' });
  }
}
