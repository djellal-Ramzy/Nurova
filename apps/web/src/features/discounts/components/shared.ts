import type { DiscountListItem } from '@nuvora/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatMoney } from '@/features/analytics/format';
import { errorCodeOf } from '@/features/orders-admin/model';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { fill, formatDate, formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { discountsKeys } from '../api';

type Copy = Dictionary['admin']['discounts'];

export const discountErrorMessage = (error: unknown, t: Dictionary): string => {
  const code = errorCodeOf(error);
  const known: Readonly<Record<string, string>> = t.admin.discounts.errors;
  return code && known[code] ? known[code] : errorMessage(error, t.errors);
};

/** One discounts change: toast, then every discounts query refreshed. */
export const useDiscountMutation = <TInput, TResult>(run: (input: TInput) => Promise<TResult>, success: (result: TResult) => string, onDone?: (result: TResult) => void) => {
  const { t } = useI18n();
  const client = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: async (result) => {
      toast.success(success(result));
      onDone?.(result);
      await client.invalidateQueries({ queryKey: discountsKeys.all });
    },
    onError: (error) => toast.error(discountErrorMessage(error, t)),
  });
};

/** "15 %", "500 DZD" or "Free delivery". */
export const valueLabel = (locale: Locale, copy: Copy, item: Pick<DiscountListItem, 'valueType' | 'value'>): string => {
  if (item.valueType === 'free_shipping') return copy.valueTypes.free_shipping;
  if (item.valueType === 'percentage') return `${formatNumber(locale, Number(item.value ?? 0))} %`;
  return formatMoney(locale, item.value);
};

/** "1 Mar → 30 Mar", "From 1 Mar", "Until 30 Mar" or "No limit". */
export const periodLabel = (locale: Locale, copy: Copy, startsAt: string | null, endsAt: string | null): string => {
  if (startsAt && endsAt) return fill(copy.period, { start: formatDate(locale, startsAt), end: formatDate(locale, endsAt) });
  if (startsAt) return fill(copy.from, { date: formatDate(locale, startsAt) });
  if (endsAt) return fill(copy.until, { date: formatDate(locale, endsAt) });
  return copy.noLimit;
};

/** "3 / 100", or "3" without a limit. */
export const usesLabel = (locale: Locale, copy: Copy, uses: number, limit: number | null): string =>
  limit === null ? formatNumber(locale, uses) : fill(copy.usesOf, { uses: formatNumber(locale, uses), limit: formatNumber(locale, limit) });
