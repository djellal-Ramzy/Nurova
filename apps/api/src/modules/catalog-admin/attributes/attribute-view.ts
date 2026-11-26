import { ATTRIBUTE_KINDS, type AttributeDefinitionView, type AttributeKind } from '@nuvora/contracts';
import type { Prisma } from '@nuvora/database';

export const ATTRIBUTE_INCLUDE = {
  options: { orderBy: [{ position: 'asc' }, { code: 'asc' }] },
} satisfies Prisma.AttributeDefinitionInclude;

type AttributeRow = Prisma.AttributeDefinitionGetPayload<{ include: typeof ATTRIBUTE_INCLUDE }>;

/** Kinds whose values are chosen from the definition's options. */
export const OPTION_KINDS: readonly AttributeKind[] = ['select', 'multiselect'];

const isAttributeKind = (value: string): value is AttributeKind => ATTRIBUTE_KINDS.some((kind) => kind === value);

/** The column has a CHECK on the same list (migration 0016). */
export const toAttributeKind = (kind: string): AttributeKind => {
  if (!isAttributeKind(kind)) throw new Error(`Unknown attribute kind "${kind}"`);
  return kind;
};

export const toAttributeView = (row: AttributeRow): AttributeDefinitionView => {
  return {
    id: row.id,
    code: row.code,
    kind: toAttributeKind(row.kind),
    unit: row.unit,
    filterable: row.filterable,
    labelAr: row.labelAr,
    labelFr: row.labelFr,
    labelEn: row.labelEn,
    position: row.position,
    isActive: row.isActive,
    options: row.options.map((option) => ({
      id: option.id,
      code: option.code,
      labelAr: option.labelAr,
      labelFr: option.labelFr,
      labelEn: option.labelEn,
      position: option.position,
    })),
  };
};
