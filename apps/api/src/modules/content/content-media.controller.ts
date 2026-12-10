import { randomUUID } from 'node:crypto';
import { Controller, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { MediaSignature } from '@nuvora/contracts';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { CurrentUser, RequirePermissions } from '../../common/auth/decorators.js';
import { PrismaService } from '../../database/prisma.service.js';
import { MediaStorage } from '../media/media-storage.js';

/** Image uploads for homepage sections: the same signed direct upload as product media, images only. */
@ApiTags('content media (back office)')
@ApiBearerAuth()
@Controller('content/media')
export class ContentMediaController {
  constructor(
    private readonly storage: MediaStorage,
    private readonly prisma: PrismaService,
  ) {}

  /** Signed parameters for one image upload (503 when media storage is not configured). */
  @Post('signatures')
  @RequirePermissions('content.write')
  async sign(@CurrentUser() actor: AuthenticatedUser): Promise<MediaSignature> {
    const signed = this.storage.signUpload('image', `content-${randomUUID()}`);
    const publicId = String(signed.params.public_id);
    await this.prisma.cloudinaryUpload.create({ data: { publicId, kind: 'image', requestedBy: actor.id } });
    return { publicId, ...signed };
  }
}
