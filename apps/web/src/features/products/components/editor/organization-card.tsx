'use client';

import { MAX_RELATED_PRODUCTS, type CategoryNode } from '@nuvora/contracts';
import { useQuery } from '@tanstack/react-query';
import { XIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/i18n-provider';
import { listProducts } from '../../api';
import type { ProductDraft } from '../../editor/draft';
import { PRODUCTS_PAGE_SIZE } from '../../query';

type Organization = Pick<ProductDraft, 'typeName' | 'brand' | 'tags' | 'categories' | 'related'>;

type OrganizationCardProps = {
  productId: string | null;
  value: Organization;
  categories: readonly CategoryNode[];
  onChange: (patch: Partial<Organization>) => void;
};

const MIN_SEARCH = 2;
const SUGGESTIONS = 6;
/** Indentation of each tree level. */
const INDENT_REM = 1.25;

/** Every category with its depth, in tree order. */
const flatten = (nodes: readonly CategoryNode[], depth = 0): { node: CategoryNode; depth: number }[] =>
  nodes.flatMap((node) => [{ node, depth }, ...flatten(node.children, depth + 1)]);

export const OrganizationCard = ({ productId, value, categories, onChange }: OrganizationCardProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.catalog.editor.organization;
  const chosen = new Map(value.categories.map((category) => [category.id, category.isPrimary]));

  const toggleCategory = (id: string, on: boolean): void => {
    const rest = value.categories.filter((category) => category.id !== id);
    const next = on ? [...rest, { id, isPrimary: rest.length === 0 }] : rest;
    // The first remaining category becomes the main one when the main one leaves.
    const hasPrimary = next.some((category) => category.isPrimary);
    onChange({ categories: hasPrimary ? next : next.map((category, index) => ({ ...category, isPrimary: index === 0 })) });
  };

  const makePrimary = (id: string): void => onChange({ categories: value.categories.map((category) => ({ ...category, isPrimary: category.id === id })) });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="product-type">{copy.type}</FieldLabel>
            <Input id="product-type" value={value.typeName} onChange={(event) => onChange({ typeName: event.target.value })} />
            <FieldDescription>{copy.typeHint}</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="product-brand">{copy.brand}</FieldLabel>
            <Input id="product-brand" value={value.brand} onChange={(event) => onChange({ brand: event.target.value })} />
          </Field>
          <Field>
            <FieldLabel htmlFor="product-tags">{copy.tags}</FieldLabel>
            <Input id="product-tags" value={value.tags} onChange={(event) => onChange({ tags: event.target.value })} />
            <FieldDescription>{copy.tagsHint}</FieldDescription>
          </Field>
          <Field>
            <FieldLabel>{copy.categories}</FieldLabel>
            {categories.length === 0 ? <p className="text-sm text-muted-foreground">{copy.noCategory}</p> : null}
            <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto">
              {flatten(categories).map(({ node, depth }) => (
                <li key={node.id} className="flex items-center gap-2 text-sm" style={{ paddingInlineStart: `${depth * INDENT_REM}rem` }}>
                  <Checkbox id={`category-${node.id}`} checked={chosen.has(node.id)} onCheckedChange={(on) => toggleCategory(node.id, on === true)} />
                  <label htmlFor={`category-${node.id}`} className="flex-1" dir="auto">{node.translations.ar.name}</label>
                  {chosen.has(node.id) ? (
                    <Button type="button" size="xs" variant={chosen.get(node.id) ? 'secondary' : 'ghost'} onClick={() => makePrimary(node.id)} aria-pressed={chosen.get(node.id)}>
                      {copy.primary}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          </Field>
          <RelatedPicker productId={productId} value={value.related} onChange={(related) => onChange({ related })} />
        </FieldGroup>
      </CardContent>
    </Card>
  );
};

type RelatedPickerProps = { productId: string | null; value: Organization['related']; onChange: (value: Organization['related']) => void };

const RelatedPicker = ({ productId, value, onChange }: RelatedPickerProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.catalog.editor.organization;
  const [search, setSearch] = useState('');
  const term = search.trim();
  const found = useQuery({
    queryKey: ['admin-products-related', term],
    queryFn: () => listProducts({ q: term, sort: 'title', order: 'asc', page: 1, pageSize: PRODUCTS_PAGE_SIZE }),
    enabled: term.length >= MIN_SEARCH,
  });
  const taken = new Set([...value.map((item) => item.id), ...(productId ? [productId] : [])]);
  const suggestions = (found.data?.items ?? []).filter((item) => !taken.has(item.id)).slice(0, SUGGESTIONS);
  const full = value.length >= MAX_RELATED_PRODUCTS;

  return (
    <Field>
      <FieldLabel htmlFor="product-related">{copy.related}</FieldLabel>
      <ul className="flex flex-wrap gap-2">
        {value.map((item) => (
          <li key={item.id} className="flex items-center gap-1 rounded-full border px-3 py-1 text-sm">
            <span dir="auto">{item.title}</span>
            <Button type="button" size="icon-xs" variant="ghost" aria-label={`${copy.remove}: ${item.title}`} onClick={() => onChange(value.filter((other) => other.id !== item.id))}>
              <XIcon />
            </Button>
          </li>
        ))}
      </ul>
      <Input id="product-related" placeholder={copy.relatedSearch} value={search} disabled={full} onChange={(event) => setSearch(event.target.value)} />
      {suggestions.length > 0 ? (
        <ul className="flex flex-col rounded-md border">
          {suggestions.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="w-full px-3 py-2 text-start text-sm hover:bg-muted"
                onClick={() => {
                  onChange([...value, { id: item.id, title: item.title }]);
                  setSearch('');
                }}
              >
                <span dir="auto">{item.title}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <FieldDescription>{copy.relatedHint}</FieldDescription>
    </Field>
  );
};
