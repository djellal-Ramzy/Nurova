'use client';

import { NEW_ARRIVALS_COUNT } from '@nuvora/validation';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { LOCALE_DEFINITIONS } from '@/i18n/config';
import { fill, formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useCategoryOptions } from '../../query';
import { countRailProducts, type RailPreviewInput } from './rail-preview-action';
import type { SectionDraft } from './section-draft';

const TYPING_PAUSE_MS = 400;

/** A count being typed (empty, out of range) previews as the nearest allowed one. */
const clampCount = (count: number): number =>
  Number.isFinite(count) ? Math.min(NEW_ARRIVALS_COUNT.max, Math.max(NEW_ARRIVALS_COUNT.min, Math.round(count))) : NEW_ARRIVALS_COUNT.fallback;

/** The draft as the storefront reads a rail; a category rail needs the category's shop slug. */
const previewInput = (draft: SectionDraft<'product_rail'>, categorySlug: string | null): RailPreviewInput => ({
  source: draft.source,
  categorySlug,
  productIds: draft.productIds,
  count: clampCount(draft.count),
});

/** A line under a product row: how many products it shows right now, or that it will be hidden. */
export const RailPreviewCount = ({ draft }: { draft: SectionDraft<'product_rail'> }): ReactNode => {
  const { t, locale } = useI18n();
  const copy = t.admin.content.forms;
  const { data: categories = [] } = useCategoryOptions();
  const slug = categories.find((category) => category.id === draft.categoryId)?.slug ?? null;
  // Typing a count or picking products must not ask the shop on every key.
  const key = useDebouncedValue(JSON.stringify(previewInput(draft, slug)), TYPING_PAUSE_MS);
  const { data: total, isPending, isError } = useQuery({
    queryKey: ['content', 'rail-preview', key],
    queryFn: () => countRailProducts(JSON.parse(key) as RailPreviewInput),
  });

  let line = copy.previewLoading;
  if (isError) line = copy.previewError;
  else if (!isPending) {
    const shown = total ? Math.min(total, draft.source === 'picked' ? total : draft.count) : 0;
    line = shown > 0 ? fill(copy.previewShows[new Intl.PluralRules(LOCALE_DEFINITIONS[locale].intl).select(shown)], { count: formatNumber(locale, shown) }) : copy.previewNothing;
  }
  return (
    <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
      {line}
    </p>
  );
};
