import type {
  AttributeDefinitionView,
  AttributeOptionView,
  CategoryAttributeView,
  CategoryNode,
  InventoryLevel,
  MediaSignature,
  StaffStockReason,
  StockMovementsPage,
} from '@nuvora/contracts';
import type { ContentLocale } from '@nuvora/validation';
import { authorizedRequest } from '@/features/auth/session/session-store';
import type { toAttributePayload } from './attribute-form';

const segment = (value: string): string => encodeURIComponent(value);

export type CategoryTranslationInput = { name: string; slug: string; description: string | null };

export type CategoryInput = {
  parentId?: string;
  isActive?: boolean;
  translations: { ar: CategoryTranslationInput } & Partial<Record<Exclude<ContentLocale, 'ar'>, CategoryTranslationInput | null>>;
};

/** Categories (products.read to look, products.write to change; enforced by the API). */
export const listCategories = (): Promise<CategoryNode[]> => authorizedRequest('/categories');

export const createCategory = (body: CategoryInput): Promise<CategoryNode> => authorizedRequest('/categories', { method: 'POST', body });

export const updateCategory = (id: string, body: Partial<CategoryInput>): Promise<CategoryNode> =>
  authorizedRequest(`/categories/${segment(id)}`, { method: 'PATCH', body });

export const moveCategory = (id: string, parentId: string | null): Promise<CategoryNode> =>
  authorizedRequest(`/categories/${segment(id)}/move`, { method: 'POST', body: { parentId } });

export const deleteCategory = (id: string, force: boolean): Promise<void> =>
  authorizedRequest(`/categories/${segment(id)}`, { method: 'DELETE', query: force ? { force: true } : {} });

/** A category's picture: sign, upload straight to storage, then attach the verified upload. */
export const signCategoryImage = (): Promise<MediaSignature> => authorizedRequest('/categories/media/signatures', { method: 'POST' });

export const setCategoryImage = (id: string, publicId: string): Promise<CategoryNode> =>
  authorizedRequest(`/categories/${segment(id)}/image`, { method: 'PUT', body: { publicId } });

export const clearCategoryImage = (id: string): Promise<CategoryNode> => authorizedRequest(`/categories/${segment(id)}/image`, { method: 'DELETE' });

export const getCategoryAttributes = (id: string): Promise<CategoryAttributeView[]> => authorizedRequest(`/categories/${segment(id)}/attributes`);

export const setCategoryAttributes = (id: string, items: readonly { attributeId: string; isRequired: boolean; position: number }[]): Promise<CategoryAttributeView[]> =>
  authorizedRequest(`/categories/${segment(id)}/attributes`, { method: 'PUT', body: { items } });

export const listAttributes = (): Promise<AttributeDefinitionView[]> => authorizedRequest('/attributes');

export const createAttribute = (body: ReturnType<typeof toAttributePayload>): Promise<AttributeDefinitionView> =>
  authorizedRequest('/attributes', { method: 'POST', body });

export const updateAttribute = (
  id: string,
  body: Partial<{ unit: string | null; filterable: boolean; labelAr: string; labelFr: string | null; labelEn: string | null; isActive: boolean }>,
): Promise<AttributeDefinitionView> => authorizedRequest(`/attributes/${segment(id)}`, { method: 'PATCH', body });

export const deleteAttribute = (id: string): Promise<void> => authorizedRequest(`/attributes/${segment(id)}`, { method: 'DELETE' });

export const addAttributeOption = (id: string, body: { code: string; labelAr: string; labelFr: string | null; labelEn: string | null }): Promise<AttributeOptionView> =>
  authorizedRequest(`/attributes/${segment(id)}/options`, { method: 'POST', body });

export const deleteAttributeOption = (id: string, optionId: string): Promise<void> =>
  authorizedRequest(`/attributes/${segment(id)}/options/${segment(optionId)}`, { method: 'DELETE' });

/** Stock (inventory.read to look, inventory.adjust to change). */
export const adjustStock = (body: { variantId: string; reason: StaffStockReason; note?: string } & ({ delta: number } | { setTo: number })): Promise<InventoryLevel> =>
  authorizedRequest('/inventory/adjustments', { method: 'POST', body });

export const stockMovements = (variantId: string, page: number): Promise<StockMovementsPage> =>
  authorizedRequest('/inventory/movements', { query: { variantId, page } });

export const setLowStockThreshold = (variantId: string, lowStockThreshold: number | null): Promise<InventoryLevel> =>
  authorizedRequest(`/inventory/items/${segment(variantId)}`, { method: 'PATCH', body: { lowStockThreshold } });
