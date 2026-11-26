import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { AttributeDefinitionView, AttributeOptionView } from '@nuvora/contracts';
import { PrismaService } from '../../../database/prisma.service.js';
import { conflictOnDuplicate } from '../catalog-errors.js';
import { ATTRIBUTE_INCLUDE, OPTION_KINDS, toAttributeView } from './attribute-view.js';
import type { CreateAttributeDto, CreateAttributeOptionDto, UpdateAttributeDto, UpdateAttributeOptionDto } from './attributes.dto.js';

const optionsNotAllowed = (): BadRequestException =>
  new BadRequestException({ message: 'Only select attributes have options', code: 'options_not_allowed' });

const optionData = (option: CreateAttributeOptionDto, fallbackPosition: number) => ({
  code: option.code,
  labelAr: option.labelAr,
  labelFr: option.labelFr ?? null,
  labelEn: option.labelEn ?? null,
  position: option.position ?? fallbackPosition,
});

/**
 * Attribute definitions and their options. Code and kind are fixed once
 * created (values and filter URLs depend on them); a definition or option
 * that products use cannot be deleted, only deactivated or relabelled.
 */
@Injectable()
export class AttributesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<AttributeDefinitionView[]> {
    const rows = await this.prisma.attributeDefinition.findMany({ include: ATTRIBUTE_INCLUDE, orderBy: [{ position: 'asc' }, { code: 'asc' }] });
    return rows.map(toAttributeView);
  }

  async create(input: CreateAttributeDto): Promise<AttributeDefinitionView> {
    const options = input.options ?? [];
    if (options.length > 0 && !OPTION_KINDS.includes(input.kind)) throw optionsNotAllowed();
    if (new Set(options.map((option) => option.code)).size !== options.length) {
      throw new BadRequestException({ message: 'An option code is listed twice', code: 'duplicate_option_code' });
    }
    const row = await conflictOnDuplicate(
      () =>
        this.prisma.attributeDefinition.create({
          data: {
            code: input.code,
            kind: input.kind,
            unit: input.unit ?? null,
            filterable: input.filterable ?? false,
            labelAr: input.labelAr,
            labelFr: input.labelFr ?? null,
            labelEn: input.labelEn ?? null,
            position: input.position ?? 0,
            isActive: input.isActive ?? true,
            options: { create: options.map((option, index) => optionData(option, index)) },
          },
          include: ATTRIBUTE_INCLUDE,
        }),
      'code_taken',
      'This code is already used',
    );
    return toAttributeView(row);
  }

  async update(id: string, input: UpdateAttributeDto): Promise<AttributeDefinitionView> {
    await this.require(id);
    const row = await this.prisma.attributeDefinition.update({
      where: { id },
      data: {
        unit: input.unit,
        filterable: input.filterable,
        labelAr: input.labelAr,
        labelFr: input.labelFr,
        labelEn: input.labelEn,
        position: input.position,
        isActive: input.isActive,
      },
      include: ATTRIBUTE_INCLUDE,
    });
    return toAttributeView(row);
  }

  async remove(id: string): Promise<void> {
    await this.require(id);
    const used = await this.prisma.productAttributeValue.count({ where: { attributeId: id } });
    if (used > 0) throw new ConflictException({ message: 'Products use this attribute; deactivate it instead', code: 'attribute_in_use' });
    await this.prisma.attributeDefinition.delete({ where: { id } });
  }

  async addOption(attributeId: string, input: CreateAttributeOptionDto): Promise<AttributeOptionView> {
    const attribute = await this.require(attributeId);
    if (!OPTION_KINDS.includes(attribute.kind)) throw optionsNotAllowed();
    const position = input.position ?? (await this.prisma.attributeOption.count({ where: { attributeId } }));
    const row = await conflictOnDuplicate(
      () => this.prisma.attributeOption.create({ data: { attributeId, ...optionData(input, position) } }),
      'code_taken',
      'This option code is already used',
    );
    return toAttributeView({ ...attribute, options: [row] }).options[0];
  }

  async updateOption(attributeId: string, optionId: string, input: UpdateAttributeOptionDto): Promise<AttributeOptionView> {
    const attribute = await this.require(attributeId);
    await this.requireOption(attributeId, optionId);
    const row = await this.prisma.attributeOption.update({
      where: { id: optionId },
      data: { labelAr: input.labelAr, labelFr: input.labelFr, labelEn: input.labelEn, position: input.position },
    });
    return toAttributeView({ ...attribute, options: [row] }).options[0];
  }

  async removeOption(attributeId: string, optionId: string): Promise<void> {
    await this.requireOption(attributeId, optionId);
    const used = await this.prisma.productAttributeValueOption.count({ where: { optionId } });
    if (used > 0) throw new ConflictException({ message: 'Products use this option', code: 'option_in_use' });
    await this.prisma.attributeOption.delete({ where: { id: optionId } });
  }

  private async require(id: string) {
    const attribute = await this.prisma.attributeDefinition.findUnique({ where: { id }, include: ATTRIBUTE_INCLUDE });
    if (!attribute) throw new NotFoundException('Attribute not found');
    return { ...attribute, kind: toAttributeView(attribute).kind };
  }

  private async requireOption(attributeId: string, optionId: string): Promise<void> {
    const option = await this.prisma.attributeOption.findFirst({ where: { id: optionId, attributeId }, select: { id: true } });
    if (!option) throw new NotFoundException('Option not found');
  }
}
