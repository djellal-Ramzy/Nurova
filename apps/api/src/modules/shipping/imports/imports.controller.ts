import { Body, Controller, Get, HttpCode, HttpStatus, NotFoundException, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import { SHIPPING_IMPORT_KINDS, type ShippingImportKind, type ShippingImportResult } from '@nuvora/contracts';
import { IsBoolean, IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import type { Response } from 'express';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { CurrentUser, RequestMeta, RequirePermissions, type RequestMetadata } from '../../../common/auth/decorators.js';
import { TEMPLATES } from './import-templates.js';
import { ShippingImportsService } from './shipping-imports.service.js';

/** Under the API's 100 kB JSON limit; a coverage file of every Algerian commune is about 30 kB. */
const MAX_CONTENT_LENGTH = 90_000;
const MAX_FILE_NAME_LENGTH = 200;

export class ShippingImportDto {
  @ApiProperty({ enum: SHIPPING_IMPORT_KINDS })
  @IsIn(SHIPPING_IMPORT_KINDS)
  kind!: ShippingImportKind;

  @ApiProperty({ example: 'tarifs-ems.csv' })
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_FILE_NAME_LENGTH)
  fileName!: string;

  @ApiProperty({ description: 'CSV text in the NUVORA template (UTF-8, "," or ";")' })
  @IsString()
  @MaxLength(MAX_CONTENT_LENGTH, { message: `The file is too large (at most ${MAX_CONTENT_LENGTH} characters): split it` })
  content!: string;

  @ApiProperty({ description: 'true: check only, save nothing' })
  @IsBoolean()
  dryRun!: boolean;
}

/** Coverage and rate files for a connection (shipping.manage), and the templates to fill (shipping.read). */
@ApiTags('shipping')
@ApiBearerAuth()
@Controller('shipping')
export class ShippingImportsController {
  constructor(private readonly imports: ShippingImportsService) {}

  @Post('connections/:id/imports')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('shipping.manage')
  async import(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: ShippingImportDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<ShippingImportResult> {
    return this.imports.import(id, input, { actorId: user.id, ipAddress: meta.ipAddress });
  }

  @Get('imports/templates/:kind')
  @RequirePermissions('shipping.read')
  template(@Param('kind') kind: string, @Res({ passthrough: true }) response: Response): string {
    if (!(SHIPPING_IMPORT_KINDS as readonly string[]).includes(kind)) throw new NotFoundException({ message: 'Unknown template', code: 'unknown_template' });
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', `attachment; filename="nuvora-${kind}-template.csv"`);
    return TEMPLATES[kind as ShippingImportKind];
  }
}
