import { Controller, Get, Param, ParseIntPipe } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { CommuneOption, WilayaOption } from '@nuvora/contracts';
import { Public } from '../../common/auth/decorators.js';
import { PrismaService } from '../../database/prisma.service.js';

/**
 * Algerian administrative divisions for address forms: public and read-only,
 * straight from the reference tables (wilayas, communes).
 */
@ApiTags('geography')
@Controller('geo/wilayas')
export class GeoController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Public()
  async wilayas(): Promise<WilayaOption[]> {
    return this.prisma.wilaya.findMany({
      where: { isActive: true },
      orderBy: { id: 'asc' },
      select: { id: true, code: true, nameFr: true, nameAr: true },
    });
  }

  @Get(':id/communes')
  @Public()
  async communes(@Param('id', ParseIntPipe) wilayaId: number): Promise<CommuneOption[]> {
    return this.prisma.commune.findMany({
      where: { wilayaId, isActive: true },
      orderBy: { nameFr: 'asc' },
      select: { id: true, nameFr: true, nameAr: true },
    });
  }
}
