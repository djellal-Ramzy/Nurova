import { ATTRIBUTE_KINDS, type AttributeDefinitionView, type AttributeKind } from '@nuvora/contracts';
import type { Prisma } from '@nuvora/database';

export const ATTRIBUTE_INCLUDE = {
  options: { orderBy: [{ position: 'asc' }, { code: 'asc' }] },
} satisfies Prisma.AttributeDefinitionInclude;

type AttributeRow = Prisma.AttributeDefinitionGetPayload<{ include: typeof ATTRIBUTE_INCLUDE }>;

/** Kinds whose values are chosen from the definition's options. */
export const OPTION_KINDS: readonly AttributeKind[] = ['select', 'multiselect'];

const isAttributeKind = (value: string): value is AttributeKind => ATTRIBUTE_KINDS.some((kind) => kind === value);

export const toAttributeView = (row: AttributeRow): AttributeDefinitionView => {
  // The column has a CHECK on the same list (migration 0016).
  if (!isAttributeKind(row.kind)) throw new Error(`Unknown attribute kind "${row.kind}"`);
  return {
    id: row.id,
    code: row.code,
    kind: row.kind,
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
