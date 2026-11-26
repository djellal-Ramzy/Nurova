/** Catalogue structure as the back office sees it (categories and attribute definitions). */

export type ContentLocaleKey = 'ar' | 'fr' | 'en';

export type CategoryTranslationFields = {
  name: string;
  slug: string;
  description: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
};

export type CategoryNode = {
  id: string;
  parentId: string | null;
  /** Ancestor ids then its own, joined: "/<root>/<child>". */
  path: string;
  position: number;
  isActive: boolean;
  imageUrl: string | null;
  /** Arabic always present; French and English only when written. */
  translations: { ar: CategoryTranslationFields } & Partial<Record<'fr' | 'en', CategoryTranslationFields>>;
  productCount: number;
  children: CategoryNode[];
};

export const ATTRIBUTE_KINDS = ['text', 'number', 'boolean', 'select', 'multiselect'] as const;
export type AttributeKind = (typeof ATTRIBUTE_KINDS)[number];

export type AttributeOptionView = {
  id: string;
  code: string;
  labelAr: string;
  labelFr: string | null;
  labelEn: string | null;
  position: number;
};

export type AttributeDefinitionView = {
  id: string;
  code: string;
  kind: AttributeKind;
  unit: string | null;
  filterable: boolean;
  labelAr: string;
  labelFr: string | null;
  labelEn: string | null;
  position: number;
  isActive: boolean;
  options: AttributeOptionView[];
};

export type CategoryAttributeView = {
  attribute: AttributeDefinitionView;
  isRequired: boolean;
  position: number;
  /** The ancestor that offers it, or null when the category itself does. */
  inheritedFrom: string | null;
};
