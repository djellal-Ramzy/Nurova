import type { Prisma } from '@nuvora/database';

type Client = Prisma.TransactionClient;

const PATH_SEPARATOR = '/';

/** Attributes the given categories offer, their ancestors' included. */
export const offeredAttributeIds = async (client: Client, categories: readonly { id: string; path: string }[]): Promise<Set<string>> => {
  const lineage = [...new Set(categories.flatMap((category) => [...category.path.split(PATH_SEPARATOR).filter(Boolean), category.id]))];
  if (lineage.length === 0) return new Set();
  const links = await client.categoryAttribute.findMany({ where: { categoryId: { in: lineage } }, select: { attributeId: true } });
  return new Set(links.map((link) => link.attributeId));
};

/** Attributes the product's current categories offer. */
export const offeredForProduct = async (client: Client, productId: string): Promise<Set<string>> => {
  const links = await client.productCategory.findMany({ where: { productId }, select: { category: { select: { id: true, path: true } } } });
  return offeredAttributeIds(
    client,
    links.map((link) => link.category),
  );
};
