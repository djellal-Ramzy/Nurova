import type { AttributeKind } from '@nuvora/contracts';

export type AttributeOptionForm = { code: string; labelAr: string; labelFr: string; labelEn: string };

export type AttributeForm = {
  code: string;
  kind: AttributeKind;
  unit: string;
  filterable: boolean;
  labelAr: string;
  labelFr: string;
  labelEn: string;
  options: AttributeOptionForm[];
};

export const EMPTY_ATTRIBUTE_FORM: AttributeForm = { code: '', kind: 'text', unit: '', filterable: false, labelAr: '', labelFr: '', labelEn: '', options: [] };

/** Kinds whose values are picked from a list of options. */
export const LIST_KINDS: readonly AttributeKind[] = ['select', 'multiselect'];

const orNull = (value: string): string | null => (value.trim() ? value.trim() : null);

/** POST /api/attributes body: options only for list kinds, blank option rows left out. */
export const toAttributePayload = (form: AttributeForm) => ({
  code: form.code.trim(),
  kind: form.kind,
  unit: orNull(form.unit),
  filterable: form.filterable,
  labelAr: form.labelAr.trim(),
  labelFr: orNull(form.labelFr),
  labelEn: orNull(form.labelEn),
  ...(LIST_KINDS.includes(form.kind)
    ? {
        options: form.options
          .filter((option) => option.code.trim() && option.labelAr.trim())
          .map((option) => ({ code: option.code.trim(), labelAr: option.labelAr.trim(), labelFr: orNull(option.labelFr), labelEn: orNull(option.labelEn) })),
      }
    : {}),
});
