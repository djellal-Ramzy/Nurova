import { Body, Controller, Param, ParseUUIDPipe, Patch, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AdminProduct, AdminVariant } from '@nuvora/contracts';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { CurrentUser, RequirePermissions } from '../../../common/auth/decorators.js';
import { PatchVariantDto, SaveVariantsDto } from './variants.dto.js';
import { VariantsService } from './variants.service.js';

@ApiTags('variants (back office)')
@ApiBearerAuth()
@Controller()
export class VariantsController {
  constructor(private readonly variants: VariantsService) {}

  /** Options, values and the whole matrix in one atomic save. Stock fields also need inventory.adjust. */
  @Put('products/:id/variants')
  @RequirePermissions('products.write')
  async saveMatrix(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: SaveVariantsDto,
  ): Promise<AdminProduct> {
    return this.variants.saveMatrix(actor, id, input);
  }

  @Patch('variants/:id')
  @RequirePermissions('products.write')
  async patch(@Param('id', ParseUUIDPipe) id: string, @Body() input: PatchVariantDto): Promise<AdminVariant> {
    return this.variants.patch(id, input);
  }
}
