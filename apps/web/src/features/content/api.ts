import type {
  AdminPage,
  AdminPageSummary,
  AdminSection,
  ContentCampaignOption,
  ContentCategoryOption,
  ContentProductOption,
  MediaSignature,
  PageTranslationInput,
} from '@nuvora/contracts';
import type { ContentLocale, PageKey, SectionKind } from '@nuvora/validation';
import { authorizedRequest } from '@/features/auth/session/session-store';
import { uploadToStorage } from '@/features/products/editor/api';
import { ApiError, HttpStatus } from '@/services/api/api-error';

/** Back-office store content (content.* permissions, enforced by the API). */

const segment = (value: string): string => encodeURIComponent(value);

export type SavePageInput = {
  isActive: boolean;
  translations: Partial<Record<ContentLocale, PageTranslationInput>>;
};

export type CreateSectionInput = {
  kind: SectionKind;
  config: unknown;
  isActive?: boolean;
  startsAt?: string;
  endsAt?: string;
};

/** Any of the fields; null clears a schedule bound. The config is re-validated against the section's kind. */
export type UpdateSectionInput = Partial<{
  config: unknown;
  isActive: boolean;
  startsAt: string | null;
  endsAt: string | null;
}>;

/** An uploaded image as a section config stores it (alt texts are added by the form). */
export type UploadedImage = { publicId: string; width: number; height: number };

export const listPages = (): Promise<AdminPageSummary[]> => authorizedRequest('/content/pages');

export const getPage = (key: PageKey): Promise<AdminPage> => authorizedRequest(`/content/pages/${segment(key)}`);

export const savePage = (key: PageKey, body: SavePageInput): Promise<AdminPage> =>
  authorizedRequest(`/content/pages/${segment(key)}`, { method: 'PUT', body });

export const listSections = (): Promise<AdminSection[]> => authorizedRequest('/content/sections');

/** The catalogue categories a collection tile can point at (content.read). */
export const listCategoryOptions = (): Promise<ContentCategoryOption[]> => authorizedRequest('/content/sections/category-options');

/** The campaigns a homepage spotlight can point at, ended ones included (content.read). */
export const campaignOptions = (): Promise<ContentCampaignOption[]> => authorizedRequest('/content/sections/campaign-options');

/** Up to 20 products whose title matches `q`, for a hand-picked row (content.read). */
export const productOptions = (q: string): Promise<ContentProductOption[]> =>
  authorizedRequest(`/content/sections/product-options?q=${segment(q)}`);

/** The products with these ids (at most 24), in this order; unknown ids are left out (content.read). */
export const productsByIds = (ids: readonly string[]): Promise<ContentProductOption[]> =>
  authorizedRequest(`/content/sections/product-options?${ids.map((id) => `ids=${segment(id)}`).join('&')}`);

export const createSection = (body: CreateSectionInput): Promise<AdminSection> =>
  authorizedRequest('/content/sections', { method: 'POST', body });

export const updateSection = (id: string, body: UpdateSectionInput): Promise<AdminSection> =>
  authorizedRequest(`/content/sections/${segment(id)}`, { method: 'PATCH', body });

export const deleteSection = (id: string): Promise<void> =>
  authorizedRequest(`/content/sections/${segment(id)}`, { method: 'DELETE' });

export const reorderSections = (ids: readonly string[]): Promise<AdminSection[]> =>
  authorizedRequest('/content/sections/order', { method: 'PUT', body: { ids } });

/** Fills an empty homepage in one go (409 already_configured when sections exist). */
export const importSections = (sections: readonly CreateSectionInput[]): Promise<AdminSection[]> =>
  authorizedRequest('/content/sections/bulk', { method: 'POST', body: { sections } });

const signContentUpload = (): Promise<MediaSignature> => authorizedRequest('/content/media/signatures', { method: 'POST' });

const tooLarge = (): ApiError =>
  new ApiError({ status: HttpStatus.badRequest, messages: [], code: 'too_large', violations: [] });

/** The image's pixel size, read in the browser before it is sent. */
const imageSize = async (file: File): Promise<{ width: number; height: number }> => {
  const bitmap = await createImageBitmap(file);
  const size = { width: bitmap.width, height: bitmap.height };
  bitmap.close();
  return size;
};

/**
 * Signs an image upload, sends the file straight to the media storage and
 * returns what a section config stores. The API marks the upload attached
 * when a section referencing it is saved.
 */
export const uploadContentImage = async (file: File): Promise<UploadedImage> => {
  const signature = await signContentUpload();
  if (file.size > signature.maxBytes) throw tooLarge();
  const size = await imageSize(file);
  await uploadToStorage(signature, file);
  return { publicId: signature.publicId, ...size };
};
