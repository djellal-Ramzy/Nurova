import type {
  AdminProduct,
  AdminVariant,
  AttributeDefinitionView,
  CategoryAttributeView,
  CategoryNode,
  MediaSignature,
  ProductTranslationFields,
} from '@nuvora/contracts';
import type { ContentLocale } from '@nuvora/validation';
import { authorizedRequest } from '@/features/auth/session/session-store';
import { networkError } from '@/services/api/api-error';
import type { toVariantsPayload } from './matrix';

const segment = (value: string): string => encodeURIComponent(value);

export type TranslationInput = Omit<ProductTranslationFields, 'description' | 'shortDescription' | 'seoTitle' | 'seoDescription'> &
  Partial<Pick<ProductTranslationFields, 'description' | 'shortDescription' | 'seoTitle' | 'seoDescription'>>;

export type ProductPatch = Partial<{
  typeName: string | null;
  brand: string | null;
  tags: string[];
  categories: { id: string; isPrimary: boolean }[];
  related: string[];
}>;

export type AttributeValueInput = {
  attributeId: string;
  textAr?: string;
  textFr?: string;
  textEn?: string;
  number?: number;
  boolean?: boolean;
  optionIds?: string[];
};

export const getProduct = (id: string): Promise<AdminProduct> => authorizedRequest(`/products/${segment(id)}`);

export type CreateProductInput = {
  translations: { ar: TranslationInput } & Partial<Record<'fr' | 'en', TranslationInput>>;
  typeName?: string | null;
  brand?: string | null;
};

export const createProduct = (body: CreateProductInput): Promise<AdminProduct> => authorizedRequest('/products', { method: 'POST', body });

export const updateProduct = (id: string, patch: ProductPatch): Promise<AdminProduct> =>
  authorizedRequest(`/products/${segment(id)}`, { method: 'PATCH', body: patch });

export const putTranslation = (id: string, locale: ContentLocale, body: TranslationInput): Promise<AdminProduct> =>
  authorizedRequest(`/products/${segment(id)}/translations/${locale}`, { method: 'PUT', body });

export const removeTranslation = (id: string, locale: ContentLocale): Promise<AdminProduct> =>
  authorizedRequest(`/products/${segment(id)}/translations/${locale}`, { method: 'DELETE' });

export const saveVariants = (id: string, body: ReturnType<typeof toVariantsPayload>): Promise<AdminProduct> =>
  authorizedRequest(`/products/${segment(id)}/variants`, { method: 'PUT', body });

export const patchVariant = (id: string, body: Partial<Pick<AdminVariant, 'trackInventory' | 'allowBackorder'>>): Promise<AdminVariant> =>
  authorizedRequest(`/variants/${segment(id)}`, { method: 'PATCH', body });

export const putAttributeValues = (id: string, values: readonly AttributeValueInput[]): Promise<AdminProduct> =>
  authorizedRequest(`/products/${segment(id)}/attributes`, { method: 'PUT', body: { values } });

export const publishProduct = (id: string): Promise<AdminProduct> => authorizedRequest(`/products/${segment(id)}/publish`, { method: 'POST' });

export const archiveProduct = (id: string): Promise<AdminProduct> => authorizedRequest(`/products/${segment(id)}/archive`, { method: 'POST' });

export const deleteProduct = (id: string): Promise<void> => authorizedRequest(`/products/${segment(id)}`, { method: 'DELETE' });

export const listCategories = (): Promise<CategoryNode[]> => authorizedRequest('/categories');

export const categoryAttributes = (id: string): Promise<CategoryAttributeView[]> => authorizedRequest(`/categories/${segment(id)}/attributes`);

export const listAttributes = (): Promise<AttributeDefinitionView[]> => authorizedRequest('/attributes');

export const signUpload = (kind: 'image' | 'video'): Promise<MediaSignature> => authorizedRequest('/media/signatures', { method: 'POST', body: { kind } });

/**
 * Sends the file straight to Cloudinary with the signed parameters (the
 * secret never reaches the browser); the API then verifies and attaches it.
 */
export const uploadToStorage = async (signature: MediaSignature, file: File): Promise<void> => {
  const form = new FormData();
  form.append('file', file);
  form.append('api_key', signature.apiKey);
  form.append('signature', signature.signature);
  Object.entries(signature.params).forEach(([key, value]) => form.append(key, String(value)));
  const response = await fetch(signature.uploadUrl, { method: 'POST', body: form }).catch((error: unknown) => {
    throw networkError(error);
  });
  if (!response.ok) throw networkError(new Error(`Upload refused (HTTP ${response.status})`));
};

export const attachMedia = (productId: string, publicId: string): Promise<AdminProduct> =>
  authorizedRequest(`/products/${segment(productId)}/media`, { method: 'POST', body: { publicId } });

export const reorderMedia = (productId: string, ids: readonly string[]): Promise<AdminProduct> =>
  authorizedRequest(`/products/${segment(productId)}/media/order`, { method: 'PATCH', body: { ids } });

export const updateMedia = (
  id: string,
  body: Partial<{ altAr: string | null; altFr: string | null; altEn: string | null; featured: true }>,
): Promise<AdminProduct> => authorizedRequest(`/media/${segment(id)}`, { method: 'PATCH', body });

export const deleteMedia = (id: string): Promise<void> => authorizedRequest(`/media/${segment(id)}`, { method: 'DELETE' });
