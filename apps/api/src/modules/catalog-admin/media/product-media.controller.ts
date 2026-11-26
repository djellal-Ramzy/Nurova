import { Body, Controller, Delete, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AdminProduct, MediaSignature } from '@nuvora/contracts';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { CurrentUser, RequirePermissions } from '../../../common/auth/decorators.js';
import { AttachMediaDto, MediaOrderDto, MediaSignatureDto, UpdateMediaDto } from './product-media.dto.js';
import { ProductMediaService } from './product-media.service.js';

@ApiTags('product media (back office)')
@ApiBearerAuth()
@Controller()
export class ProductMediaController {
  constructor(private readonly media: ProductMediaService) {}

  /** Signed parameters for one direct upload to Cloudinary (503 when it is not configured). */
  @Post('media/signatures')
  @RequirePermissions('products.write')
  async sign(@CurrentUser() actor: AuthenticatedUser, @Body() input: MediaSignatureDto): Promise<MediaSignature> {
    return this.media.sign(input.kind, actor.id);
  }

  @Post('products/:id/media')
  @RequirePermissions('products.write')
  async attach(@Param('id', ParseUUIDPipe) id: string, @Body() input: AttachMediaDto): Promise<AdminProduct> {
    return this.media.attach(id, input.publicId);
  }

  @Patch('products/:id/media/order')
  @RequirePermissions('products.write')
  async reorder(@Param('id', ParseUUIDPipe) id: string, @Body() input: MediaOrderDto): Promise<AdminProduct> {
    return this.media.reorder(id, input.ids);
  }

  @Patch('media/:id')
  @RequirePermissions('products.write')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() input: UpdateMediaDto): Promise<AdminProduct> {
    return this.media.update(id, input);
  }

  @Delete('media/:id')
  @RequirePermissions('products.write')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.media.remove(id);
  }
}
