import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { AdminProduct, AttributeKind } from '@nuvora/contracts';
import { PrismaService } from '../../../database/prisma.service.js';
import { toAttributeKind } from '../attributes/attribute-view.js';
import type { AttributeValueInputDto } from './attribute-values.dto.js';
import { offeredForProduct } from './offered-attributes.js';
import { ProductsService } from './products.service.js';

const TRANSACTION_TIMEOUT_MS = 10_000;

const badRequest = (code: string, message: string): BadRequestException => new BadRequestException({ message, code });

const hasText = (value: AttributeValueInputDto): boolean =>
  value.textAr !== undefined || value.textFr !== undefined || value.textEn !== undefined;

/** Which fields each kind uses; any other field set is a mistake. Arabic is the required text. */
const KIND_RULES: Readonly<Record<AttributeKind, (value: AttributeValueInputDto) => boolean>> = {
  text: (value) => value.textAr !== undefined && value.number === undefined && value.boolean === undefined && value.optionIds === undefined,
  number: (value) => value.number !== undefined && !hasText(value) && value.boolean === undefined && value.optionIds === undefined,
  boolean: (value) => value.boolean !== undefined && !hasText(value) && value.number === undefined && value.optionIds === undefined,
  select: (value) => value.optionIds?.length === 1 && !hasText(value) && value.number === undefined && value.boolean === undefined,
  multiselect: (value) =>
    (value.optionIds?.length ?? 0) > 0 && !hasText(value) && value.number === undefined && value.boolean === undefined,
};

/**
 * A product's specifications. A value is accepted only for an attribute its
 * categories offer, in the shape the attribute's kind defines; PUT replaces
 * every value of the product.
 */
@Injectable()
export class AttributeValuesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
  ) {}

  async replace(productId: string, values: readonly AttributeValueInputDto[]): Promise<AdminProduct> {
    const attributeIds = values.map((value) => value.attributeId);
    if (new Set(attributeIds).size !== attributeIds.length) throw badRequest('duplicate_attribute', 'An attribute is listed twice');
    await this.prisma.$transaction(
      async (tx) => {
        const product = await tx.product.findFirst({ where: { id: productId, deletedAt: null }, select: { id: true } });
        if (!product) throw new NotFoundException('Product not found');
        const offered = await offeredForProduct(tx, productId);
        if (attributeIds.some((id) => !offered.has(id))) {
          throw badRequest('attribute_not_offered', 'None of the product categories offers this attribute');
        }
        const definitions = await tx.attributeDefinition.findMany({
          where: { id: { in: attributeIds } },
          select: { id: true, kind: true, options: { select: { id: true } } },
        });
        const byId = new Map(definitions.map((definition) => [definition.id, definition]));
        values.forEach((value) => {
          const definition = byId.get(value.attributeId);
          if (!definition) throw badRequest('attribute_not_offered', 'Unknown attribute');
          if (!KIND_RULES[toAttributeKind(definition.kind)](value)) {
            throw badRequest('wrong_kind', `The value does not match the attribute kind (${definition.kind})`);
          }
          const known = new Set(definition.options.map((option) => option.id));
          if ((value.optionIds ?? []).some((optionId) => !known.has(optionId))) {
            throw badRequest('unknown_option', 'The option belongs to another attribute');
          }
        });

        await tx.productAttributeValue.deleteMany({ where: { productId } });
        await Promise.all(
          values.map((value) =>
            tx.productAttributeValue.create({
              data: {
                productId,
                attributeId: value.attributeId,
                textAr: value.textAr ?? null,
                textFr: value.textFr ?? null,
                textEn: value.textEn ?? null,
                numberValue: value.number ?? null,
                booleanValue: value.boolean ?? null,
                options: { create: [...new Set(value.optionIds ?? [])].map((optionId) => ({ optionId })) },
              },
            }),
          ),
        );
        await tx.product.update({ where: { id: productId }, data: { updatedAt: new Date() } });
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
    return this.products.get(productId);
  }
}
