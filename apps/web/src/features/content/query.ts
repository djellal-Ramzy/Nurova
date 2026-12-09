'use client';

import type { AdminPage, AdminPageSummary, AdminSection, ContentCampaignOption, ContentCategoryOption, ContentProductOption } from '@nuvora/contracts';
import type { PageKey } from '@nuvora/validation';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import { toast } from 'sonner';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import {
  campaignOptions,
  createSection,
  deleteSection,
  getPage,
  importSections,
  listCategoryOptions,
  listPages,
  listSections,
  productOptions,
  productsByIds,
  reorderSections,
  savePage,
  updateSection,
  uploadContentImage,
  type CreateSectionInput,
  type SavePageInput,
  type UpdateSectionInput,
  type UploadedImage,
} from './api';

export const contentKeys = {
  all: ['content'] as const,
  pages: ['content', 'pages'] as const,
  page: (key: PageKey) => ['content', 'pages', key] as const,
  sections: ['content', 'sections'] as const,
  categoryOptions: ['content', 'category-options'] as const,
  campaignOptions: ['content', 'campaign-options'] as const,
  pickedProducts: (ids: readonly string[]) => ['content', 'picked-products', ...ids] as const,
  productOptions: (q: string) => ['content', 'product-options', q] as const,
};

type MutationOptions = {
  /** Leave errors to the caller, e.g. a form that maps them onto its fields. */
  silentErrors?: boolean;
};

/**
 * A content write: one success toast, one localized error toast (unless the
 * caller handles errors) and a refetch of the content it touches.
 */
const useContentMutation = <TVariables, TResult>(
  mutationFn: (variables: TVariables) => Promise<TResult>,
  successMessage: string,
  invalidate: readonly (readonly unknown[])[],
  { silentErrors = false }: MutationOptions,
): UseMutationResult<TResult, Error, TVariables> => {
  const queryClient = useQueryClient();
  const { t } = useI18n();
  return useMutation({
    mutationFn,
    onSuccess: async () => {
      toast.success(successMessage);
      await Promise.all(invalidate.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    },
    onError: (error) => {
      if (!silentErrors) toast.error(errorMessage(error, t.errors));
    },
  });
};

export const usePages = (): UseQueryResult<AdminPageSummary[]> =>
  useQuery({ queryKey: contentKeys.pages, queryFn: listPages });

export const usePage = (key: PageKey): UseQueryResult<AdminPage> =>
  useQuery({ queryKey: contentKeys.page(key), queryFn: () => getPage(key) });

export const useSavePage = (key: PageKey, options: MutationOptions = {}) =>
  useContentMutation((input: SavePageInput) => savePage(key, input), useI18n().t.admin.content.toast.saved, [contentKeys.pages], options);

export const useSections = (): UseQueryResult<AdminSection[]> =>
  useQuery({ queryKey: contentKeys.sections, queryFn: listSections });

export const useCreateSection = (options: MutationOptions = {}) =>
  useContentMutation(createSection, useI18n().t.admin.content.toast.created, [contentKeys.sections], options);

export const useUpdateSection = (options: MutationOptions = {}) =>
  useContentMutation(
    ({ id, input }: { id: string; input: UpdateSectionInput }) => updateSection(id, input),
    useI18n().t.admin.content.toast.updated,
    [contentKeys.sections],
    options,
  );

export const useDeleteSection = (options: MutationOptions = {}) =>
  useContentMutation(deleteSection, useI18n().t.admin.content.toast.deleted, [contentKeys.sections], options);

export const useReorderSections = (options: MutationOptions = {}) =>
  useContentMutation(
    (ids: readonly string[]) => reorderSections(ids),
    useI18n().t.admin.content.toast.reordered,
    [contentKeys.sections],
    options,
  );

export const useImportSections = (options: MutationOptions = {}) =>
  useContentMutation(
    (sections: readonly CreateSectionInput[]) => importSections(sections),
    useI18n().t.admin.content.toast.imported,
    [contentKeys.sections],
    options,
  );

/** Uploads one image for a section form; no toast on success (the preview shows it). */
export const useContentUpload = (): UseMutationResult<UploadedImage, Error, File> => {
  const { t } = useI18n();
  return useMutation({
    mutationFn: uploadContentImage,
    onError: (error) => {
      toast.error(errorMessage(error, t.errors));
    },
  });
};

/** Catalogue categories for the collection tiles' picker. */
export const useCategoryOptions = (): UseQueryResult<ContentCategoryOption[]> =>
  useQuery({ queryKey: contentKeys.categoryOptions, queryFn: listCategoryOptions });

/** Campaigns for the spotlight's picker. */
export const useCampaignOptions = (): UseQueryResult<ContentCampaignOption[]> =>
  useQuery({ queryKey: contentKeys.campaignOptions, queryFn: campaignOptions });

/** Products matching a search, for a hand-picked row. */
export const useProductOptions = (q: string): UseQueryResult<ContentProductOption[]> =>
  useQuery({ queryKey: contentKeys.productOptions(q), queryFn: () => productOptions(q), placeholderData: keepPreviousData });

/** The saved products of a hand-picked row, so reopening it shows names and pictures. Nothing is asked for an empty list. */
export const usePickedProducts = (ids: readonly string[]): UseQueryResult<ContentProductOption[]> =>
  useQuery({ queryKey: contentKeys.pickedProducts(ids), queryFn: () => productsByIds(ids), enabled: ids.length > 0 });
