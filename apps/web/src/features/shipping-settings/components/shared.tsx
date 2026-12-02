'use client';

import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useI18n } from '@/i18n/i18n-provider';
import { shippingApi, shippingKeys } from '../api';
import { shippingError, type ActionState } from '../model';

/** A shipping change: success toast (optional), translated error toast, then the listed queries refreshed. */
export const useShippingMutation = <TInput, TResult>(run: (input: TInput) => Promise<TResult>, options: { invalidate: readonly QueryKey[]; success?: string }) => {
  const { t } = useI18n();
  const client = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: async () => {
      if (options.success) toast.success(options.success);
      await Promise.all(options.invalidate.map((queryKey) => client.invalidateQueries({ queryKey })));
    },
    onError: (error) => toast.error(shippingError(error, t)),
  });
};

export type OptionItem = { value: string; label: string };

type OptionSelectProps = { id: string; value: string; items: readonly OptionItem[]; onChange: (value: string) => void; disabled?: boolean };

/** A plain single-choice select over a short list. */
export const OptionSelect = ({ id, value, items, onChange, disabled }: OptionSelectProps): ReactNode => (
  <Select items={items} value={value} onValueChange={(next) => next !== null && onChange(String(next))} disabled={disabled}>
    <SelectTrigger id={id} className="h-10 w-full">
      <SelectValue />
    </SelectTrigger>
    <SelectContent>
      <SelectGroup>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectGroup>
    </SelectContent>
  </Select>
);

const NONE = '';

/** Wilayas from NUVORA's reference (official codes), names in the interface language. */
export const useWilayaItems = (emptyLabel?: string): OptionItem[] => {
  const { locale } = useI18n();
  const wilayas = useQuery({ queryKey: shippingKeys.wilayas, queryFn: shippingApi.wilayas });
  const items = (wilayas.data ?? []).map((wilaya) => ({ value: String(wilaya.id), label: `${wilaya.code} · ${locale === 'ar' ? wilaya.nameAr : wilaya.nameFr}` }));
  return emptyLabel ? [{ value: NONE, label: emptyLabel }, ...items] : items;
};

export const useCommuneItems = (wilayaId: number | null, emptyLabel: string): OptionItem[] => {
  const { locale } = useI18n();
  const communes = useQuery({ queryKey: shippingKeys.communes(wilayaId ?? 0), queryFn: () => shippingApi.communes(wilayaId ?? 0), enabled: wilayaId !== null });
  return [{ value: NONE, label: emptyLabel }, ...(communes.data ?? []).map((commune) => ({ value: String(commune.id), label: locale === 'ar' ? commune.nameAr : commune.nameFr }))];
};

export const toOptionalNumber = (value: string): number | null => (value === NONE ? null : Number(value));

/** A place as staff read it: "Wilaya · Commune", in the interface language. */
export const placeName = (place: { wilaya: { nameFr: string; nameAr: string } | null; commune: { nameFr: string; nameAr: string } | null }, locale: string, wholeWilaya: string): string => {
  const name = (item: { nameFr: string; nameAr: string }) => (locale === 'ar' ? item.nameAr : item.nameFr);
  const wilaya = place.wilaya ? name(place.wilaya) : '—';
  return `${wilaya} · ${place.commune ? name(place.commune) : wholeWilaya}`;
};

type ActionButtonProps = { state: ActionState; hint: string | undefined; label: string; onClick: () => void; variant: 'outline' | 'destructive'; disabled: boolean };

/** A disabled action keeps its reason visible (tooltip text and accessible description); read-only staff do not see it. */
export const ActionButton = ({ state, hint, label, onClick, variant, disabled }: ActionButtonProps): ReactNode =>
  state.reason === 'readOnly' ? null : (
    <Button type="button" variant={variant} onClick={onClick} disabled={!state.enabled || disabled} title={hint} aria-description={hint}>
      {label}
    </Button>
  );
