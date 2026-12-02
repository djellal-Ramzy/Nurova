import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AdminProduct, AdminVariant } from '@nuvora/contracts';
import type { Prisma } from '@nuvora/database';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { PrismaService } from '../../../database/prisma.service.js';
import { InventoryService } from '../../inventory/inventory.service.js';
import { conflictOnDuplicate } from '../catalog-errors.js';
import { ProductsService } from '../products/products.service.js';
import { planMatrix, type PlannedRow } from './matrix-plan.js';
import type { MatrixRowDto, OptionInputDto, PatchVariantDto, SaveVariantsDto } from './variants.dto.js';

type Tx = Prisma.TransactionClient;

const MATRIX_TIMEOUT_MS = 30_000;
const DEFAULT_TITLE = 'Default';
const TITLE_SEPARATOR = ' / ';
const KEY_SEPARATOR = '|';
/** Appended to a retired variant's SKU: frees it for reuse. */
const DELETED_SKU_MARK = '--deleted-';

type ExistingVariant = { id: string; sku: string; combinationKey: string | null };
type ResolvedRow = PlannedRow & { valueIds: string[]; key: string | null; title: string; variantId: string | null };

const skuTaken = <T>(work: () => Promise<T>): Promise<T> => conflictOnDuplicate(work, 'sku_taken', 'This SKU is already used');

/** Runs `work` on each item in order inside one transaction (a client handles one query at a time). */
const inOrder = async <T>(items: readonly T[], work: (item: T, index: number) => Promise<unknown>): Promise<void> => {
  await items.reduce<Promise<void>>(async (previous, item, index) => {
    await previous;
    await work(item, index);
  }, Promise.resolve());
};

const variantFields = (row: PatchVariantDto | MatrixRowDto) => ({
  sku: row.sku,
  barcode: row.barcode,
  price: row.price,
  compareAtPrice: row.compareAtPrice,
  costPrice: row.costPrice,
  weightGrams: row.weightGrams,
  lengthCm: row.lengthCm,
  widthCm: row.widthCm,
  heightCm: row.heightCm,
  imageId: row.imageId,
  trackInventory: row.trackInventory,
  allowBackorder: row.allowBackorder,
  isActive: row.isActive,
});

/**
 * Options and the variant matrix, saved atomically. A row keeps an existing
 * variant (its id, SKU, stock, image) when it names it, or when its
 * combination is the one that variant already had. Variants no row keeps
 * are retired: refused while they hold stock, soft-deleted when they have
 * any history (movements, orders, carts), deleted otherwise.
 */
@Injectable()
export class VariantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly products: ProductsService,
  ) {}

  async saveMatrix(actor: AuthenticatedUser, productId: string, input: SaveVariantsDto): Promise<AdminProduct> {
    if (input.variants.some((row) => row.stock !== undefined) && !actor.permissions.has('inventory.adjust')) {
      throw new ForbiddenException({ message: 'Changing stock needs inventory.adjust', code: 'inventory_adjust_required' });
    }
    const planned = planMatrix(input.options, input.variants);
    await this.prisma.$transaction(
      async (tx) => {
        await this.lockProduct(tx, productId);
        await this.requireMedia(tx, productId, input.variants.map((row) => row.imageId));
        const { valueIdByRef, labelByRef, keptValueIds, keptOptionIds } = await this.writeOptions(tx, productId, input.options);
        const existing = await tx.productVariant.findMany({ where: { productId, deletedAt: null }, select: { id: true, sku: true, combinationKey: true } });
        const resolved = this.match(planned, existing, valueIdByRef, labelByRef, input.options.length > 0);
        const keptIds = new Set(resolved.flatMap((entry) => (entry.variantId ? [entry.variantId] : [])));
        await this.retire(tx, existing.filter((variant) => !keptIds.has(variant.id)));

        // Free the SKUs and combinations of kept variants so rows can swap them.
        await tx.$executeRaw`
          UPDATE product_variants SET combination_key = NULL, sku = '~' || id::text
           WHERE id = ANY(${[...keptIds]}::uuid[])`;
        const ids = await this.writeVariants(tx, productId, resolved);
        await tx.variantOptionValue.deleteMany({ where: { variantId: { in: ids } } });
        await tx.variantOptionValue.createMany({
          data: resolved.flatMap((entry, index) => entry.valueIds.map((optionValueId) => ({ variantId: ids[index], optionValueId }))),
        });
        await tx.productOptionValue.deleteMany({ where: { option: { productId }, id: { notIn: keptValueIds } } });
        await tx.productOption.deleteMany({ where: { productId, id: { notIn: keptOptionIds } } });
        await tx.product.update({ where: { id: productId }, data: { hasVariants: input.options.length > 0, updatedAt: new Date() } });
        await this.applyStock(tx, actor.id, resolved, ids);
      },
      { timeout: MATRIX_TIMEOUT_MS },
    );
    return this.products.get(productId);
  }

  async patch(id: string, input: PatchVariantDto): Promise<AdminVariant> {
    const variant = await this.prisma.productVariant.findFirst({
      where: { id, deletedAt: null, product: { deletedAt: null } },
      select: { productId: true },
    });
    if (!variant) throw new NotFoundException('Variant not found');
    await this.requireMedia(this.prisma, variant.productId, [input.imageId]);
    await skuTaken(() => this.prisma.productVariant.update({ where: { id }, data: variantFields(input) }));
    await this.prisma.product.update({ where: { id: variant.productId }, data: { updatedAt: new Date() } });
    const product = await this.products.get(variant.productId);
    const updated = product.variants.find((entry) => entry.id === id);
    if (!updated) throw new NotFoundException('Variant not found');
    return updated;
  }

  /** Serialises matrix saves of one product. */
  private async lockProduct(tx: Tx, productId: string): Promise<void> {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM products WHERE id = ${productId}::uuid AND deleted_at IS NULL FOR UPDATE`;
    if (rows.length === 0) throw new NotFoundException('Product not found');
  }

  private async requireMedia(client: Tx, productId: string, imageIds: readonly (string | null | undefined)[]): Promise<void> {
    const wanted = [...new Set(imageIds.filter((imageId): imageId is string => typeof imageId === 'string'))];
    if (wanted.length === 0) return;
    const found = await client.productMedia.count({ where: { productId, id: { in: wanted } } });
    if (found !== wanted.length) throw new BadRequestException({ message: 'Unknown media for this product', code: 'unknown_media' });
  }

  /**
   * Upserts options and values. An option or value without an id keeps the
   * existing one of the same name, so a client that omits ids still keeps
   * identities. Returns the value id of every request ref.
   */
  private async writeOptions(tx: Tx, productId: string, options: readonly OptionInputDto[]) {
    const existing = await tx.productOption.findMany({ where: { productId }, include: { values: true } });
    // Temporary names, so renames and swaps do not hit the unique indexes.
    await tx.$executeRaw`UPDATE product_options SET name = '~' || id::text WHERE product_id = ${productId}::uuid`;
    await tx.$executeRaw`
      UPDATE product_option_values SET value = '~' || id::text
       WHERE option_id IN (SELECT id FROM product_options WHERE product_id = ${productId}::uuid)`;

    const valueIdByRef = new Map<string, string>();
    const labelByRef = new Map<string, string>();
    const keptOptionIds: string[] = [];
    const keptValueIds: string[] = [];
    await inOrder(options, async (option, position) => {
      const current = option.id ? existing.find((candidate) => candidate.id === option.id) : existing.find((candidate) => candidate.name === option.name);
      if (option.id && !current) throw new BadRequestException({ message: 'Unknown option', code: 'unknown_option' });
      const data = { name: option.name, nameAr: option.nameAr, nameFr: option.nameFr ?? null, nameEn: option.nameEn ?? null, position };
      const saved = current
        ? await tx.productOption.update({ where: { id: current.id }, data })
        : await tx.productOption.create({ data: { productId, ...data } });
      keptOptionIds.push(saved.id);
      await inOrder(option.values, async (value, valuePosition) => {
        const known = current?.values ?? [];
        const match = value.id ? known.find((candidate) => candidate.id === value.id) : known.find((candidate) => candidate.value === value.value);
        if (value.id && !match) throw new BadRequestException({ message: 'Unknown option value', code: 'unknown_value' });
        const valueData = {
          value: value.value,
          valueAr: value.valueAr ?? null,
          valueFr: value.valueFr ?? null,
          valueEn: value.valueEn ?? null,
          swatchHex: value.swatchHex ?? null,
          position: valuePosition,
        };
        const savedValue = match
          ? await tx.productOptionValue.update({ where: { id: match.id }, data: valueData })
          : await tx.productOptionValue.create({ data: { optionId: saved.id, ...valueData } });
        keptValueIds.push(savedValue.id);
        valueIdByRef.set(value.ref, savedValue.id);
        labelByRef.set(value.ref, value.valueAr ?? value.value);
      });
    });
    return { valueIdByRef, labelByRef, keptOptionIds, keptValueIds };
  }

  /** Pairs every row with the variant it keeps: the one it names, else the one with its combination. */
  private match(
    planned: readonly PlannedRow[],
    existing: readonly ExistingVariant[],
    valueIdByRef: ReadonlyMap<string, string>,
    labelByRef: ReadonlyMap<string, string>,
    hasOptions: boolean,
  ): ResolvedRow[] {
    const liveIds = new Set(existing.map((variant) => variant.id));
    if (planned.some((entry) => entry.row.id && !liveIds.has(entry.row.id))) {
      throw new BadRequestException({ message: 'Unknown variant for this product', code: 'unknown_variant' });
    }
    const claimed = new Set(planned.flatMap((entry) => (entry.row.id ? [entry.row.id] : [])));
    const byKey = new Map(existing.map((variant) => [variant.combinationKey ?? '', variant.id]));
    return planned.map((entry) => {
      const valueIds = entry.refs.map((ref) => valueIdByRef.get(ref) ?? '');
      const key = hasOptions ? valueIds.toSorted().join(KEY_SEPARATOR) : null;
      const sameCombination = byKey.get(key ?? '');
      const reuse = sameCombination && !claimed.has(sameCombination) ? sameCombination : null;
      if (reuse) claimed.add(reuse);
      const title = hasOptions ? entry.refs.map((ref) => labelByRef.get(ref) ?? ref).join(TITLE_SEPARATOR) : DEFAULT_TITLE;
      return { ...entry, valueIds, key, title, variantId: entry.row.id ?? reuse };
    });
  }

  private async retire(tx: Tx, dropped: readonly ExistingVariant[]): Promise<void> {
    if (dropped.length === 0) return;
    const ids = dropped.map((variant) => variant.id);
    const stocked = await tx.inventoryItem.findMany({ where: { variantId: { in: ids }, onHand: { gt: 0 } }, select: { variant: { select: { sku: true } } } });
    if (stocked.length > 0) {
      throw new ConflictException({
        message: 'Adjust the stock of the removed variants to zero first',
        code: 'dropped_variant_has_stock',
        skus: stocked.map((item) => item.variant.sku).toSorted(),
      });
    }
    const history = await tx.productVariant.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        _count: {
          select: { stockMovements: true, orderItems: true, reservations: true, cartItems: true, returnItems: true, bundleAsParent: true, bundleAsChild: true },
        },
      },
    });
    const withHistory = history.filter((variant) => Object.values(variant._count).some((count) => count > 0)).map((variant) => variant.id);
    const withoutHistory = ids.filter((id) => !withHistory.includes(id));
    await tx.$executeRaw`
      UPDATE product_variants
         SET deleted_at = now(), is_active = false, sku = sku || ${DELETED_SKU_MARK} || id::text, updated_at = now()
       WHERE id = ANY(${withHistory}::uuid[])`;
    await tx.productVariant.deleteMany({ where: { id: { in: withoutHistory } } });
  }

  /** Updates kept variants and creates new ones, in row order; returns the variant id of each row. */
  private async writeVariants(tx: Tx, productId: string, resolved: readonly ResolvedRow[]): Promise<string[]> {
    const ids: string[] = [];
    await inOrder(resolved, async (entry) => {
      const data = {
        ...variantFields(entry.row),
        isActive: entry.row.isActive ?? true,
        title: entry.title,
        combinationKey: entry.key,
        position: entry.row.position ?? entry.index,
      };
      const saved = entry.variantId
        ? await skuTaken(() => tx.productVariant.update({ where: { id: entry.variantId ?? '' }, data, select: { id: true } }))
        : await skuTaken(() =>
            tx.productVariant.create({ data: { ...data, productId, sku: entry.row.sku, price: entry.row.price, title: entry.title }, select: { id: true } }),
          );
      ids.push(saved.id);
    });
    return ids;
  }

  /** Matrix stock: a count for kept variants (correction), the starting stock of new ones (received). */
  private async applyStock(tx: Tx, actorId: string, resolved: readonly ResolvedRow[], ids: readonly string[]): Promise<void> {
    await inOrder(resolved, async (entry, index) => {
      const stock = entry.row.stock;
      if (stock === undefined) return;
      const variantId = ids[index];
      if (entry.variantId) {
        await this.inventory.adjust({ variantId, setTo: stock, reason: 'correction', actorId }, tx);
        return;
      }
      if (stock > 0) await this.inventory.adjust({ variantId, delta: stock, reason: 'received', actorId }, tx);
    });
  }
}
