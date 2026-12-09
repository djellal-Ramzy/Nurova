'use client';

import type { PublicFacets } from '@nuvora/contracts';
import { ArrowRightIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { localizePath, type Locale } from '@/i18n/config';
import { formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { cn } from '@/lib/utils';
import { shopSearch, type ShopParams } from '../shop-params';
import { stagedPrice } from '../staged';
import { categoryLinkClass, categoryPath } from './shop-links';

/** The level above a category page: the parent category, or the whole shop. */
export type CategoryLevel = { upPath: string; upLabel: string; current: string };

type FacetPanelProps = {
  params: ShopParams;
  facets: PublicFacets;
  /** The listing's own address (shop, a category or an offer). */
  basePath: string;
  /** False on offer pages: category links would leave the campaign. */
  showCategories: boolean;
  /** Set on a category page. */
  categoryLevel?: CategoryLevel;
  /** Staged mode (phone sheet): choices are handed over instead of navigating. Category links stay links. */
  onChange?: (next: ShopParams) => void;
};

type Option = { key: string; label: string; count: number; checked: boolean; swatchHex?: string | null; onToggle: (on: boolean) => void };

/** Variant option keys are compared trimmed and lowercase, as the API matches them. */
const normalizePair = (pair: string): string => {
  const colon = pair.indexOf(':');
  return `${pair.slice(0, colon).trim().toLowerCase()}:${pair.slice(colon + 1).trim().toLowerCase()}`;
};

const toggled = (list: readonly string[], value: string, on: boolean, same: (a: string, b: string) => boolean = (a, b) => a === b): string[] =>
  on ? [...list.filter((entry) => !same(entry, value)), value] : list.filter((entry) => !same(entry, value));

const GROUP_TITLE = 'mb-1 text-sm font-semibold';

/**
 * The filter groups with how many products each choice leaves: categories,
 * price, variant options, attributes, in stock, on sale. A choice that would
 * leave nothing is greyed out unless it is already chosen.
 */
export const FacetPanel = ({ params, facets, basePath, showCategories, categoryLevel, onChange }: FacetPanelProps): ReactNode => {
  const { t, locale } = useI18n();
  const copy = t.shop;
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const apply = (patch: Partial<ShopParams>): void => {
    const next: ShopParams = { ...params, ...patch, page: 1 };
    if (onChange) {
      onChange(next);
      return;
    }
    startTransition(() => router.push(`${basePath}${shopSearch(next)}`, { scroll: false }));
  };

  const variantGroups = facets.variantOptions.map((group) => ({
    key: `option:${group.name}`,
    title: group.label,
    options: group.values.map((value): Option => {
      const pair = `${group.name}:${value.code}`;
      return {
        key: pair,
        label: value.label,
        count: value.count,
        swatchHex: value.swatchHex,
        checked: params.options.some((chosen) => normalizePair(chosen) === pair),
        onToggle: (on) => apply({ options: toggled(params.options, pair, on, (a, b) => normalizePair(a) === normalizePair(b)) }),
      };
    }),
  }));

  const attributeGroups = facets.attributes.map((attribute) => ({
    key: `filter:${attribute.code}`,
    title: attribute.unit ? `${attribute.label} (${attribute.unit})` : attribute.label,
    options: attribute.options.map((option): Option => {
      const pair = `${attribute.code}:${option.code}`;
      return {
        key: pair,
        // A yes/no attribute has one option with an empty label.
        label: option.label || t.admin.catalog.editor.attributes.yes,
        count: option.count,
        checked: params.filters.includes(pair),
        onToggle: (on) => apply({ filters: toggled(params.filters, pair, on) }),
      };
    }),
  }));

  return (
    <div className="flex flex-col gap-8" aria-busy={pending}>
      {showCategories ? <CategoryGroup params={params} facets={facets} locale={locale} level={categoryLevel} /> : null}
      {onChange ? (
        <StagedPriceGroup params={params} facets={facets} locale={locale} onApply={apply} />
      ) : (
        <PriceGroup key={`${params.priceMin}-${params.priceMax}`} params={params} facets={facets} locale={locale} onApply={apply} />
      )}
      {[...variantGroups, ...attributeGroups].map((group) => (
        <fieldset key={group.key} className="flex flex-col">
          <legend className={GROUP_TITLE}>{group.title}</legend>
          {group.options.map((option) => (
            <OptionRow key={option.key} option={option} locale={locale} />
          ))}
        </fieldset>
      ))}
      <div className="flex flex-col">
        <OptionRow
          locale={locale}
          option={{ key: 'inStock', label: copy.inStock, count: facets.inStock, checked: params.inStock, onToggle: (on) => apply({ inStock: on }) }}
        />
        <OptionRow locale={locale} option={{ key: 'onSale', label: copy.onSale, count: facets.onSale, checked: params.onSale, onToggle: (on) => apply({ onSale: on }) }} />
      </div>
    </div>
  );
};

const OptionRow = ({ option, locale }: { option: Option; locale: Locale }): ReactNode => {
  const disabled = option.count === 0 && !option.checked;
  return (
    <label className={cn('flex min-h-11 items-center gap-3 text-sm', disabled ? 'cursor-not-allowed text-muted-foreground' : 'cursor-pointer')}>
      <Checkbox checked={option.checked} disabled={disabled} onCheckedChange={(on) => option.onToggle(on === true)} />
      {option.swatchHex ? (
        <span aria-hidden className="size-4 shrink-0 rounded-full ring-1 ring-black/15" style={{ backgroundColor: option.swatchHex }} />
      ) : null}
      <span className="min-w-0 flex-1">{option.label}</span>
      <span className="text-xs text-muted-foreground tabular-nums">{formatNumber(locale, option.count)}</span>
    </label>
  );
};

type CategoryGroupProps = { params: ShopParams; facets: PublicFacets; locale: Locale; level?: CategoryLevel };

/** Categories stay navigation: each link carries the other filters, back on page 1. */
const CategoryGroup = ({ params, facets, locale, level }: CategoryGroupProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.shop;
  const search = shopSearch({ ...params, page: 1 });
  return (
    <nav aria-label={copy.categories} className="flex flex-col gap-1">
      <h2 className={GROUP_TITLE}>{copy.categories}</h2>
      {level ? (
        <>
          <Link href={`${level.upPath}${search}`} className={cn(categoryLinkClass(false), 'gap-2')}>
            <ArrowRightIcon aria-hidden className="size-4 shrink-0 rotate-180 rtl:rotate-0" />
            {level.upLabel}
          </Link>
          <span aria-current="page" className={categoryLinkClass(true)}>
            {level.current}
          </span>
        </>
      ) : (
        <Link href={`${localizePath(locale, '/shop')}${search}`} aria-current="page" className={categoryLinkClass(true)}>
          {copy.allProducts}
        </Link>
      )}
      {facets.categories.map((category) =>
        category.count === 0 ? (
          <span key={category.slug} className={cn(categoryLinkClass(false), 'cursor-not-allowed text-muted-foreground hover:bg-transparent', level && 'ps-6')}>
            <span className="flex-1">{category.name}</span>
            <span className="text-xs tabular-nums">{formatNumber(locale, category.count)}</span>
          </span>
        ) : (
          <Link key={category.slug} href={`${categoryPath(locale, category.slug)}${search}`} className={cn(categoryLinkClass(false), level && 'ps-6')}>
            <span className="flex-1">{category.name}</span>
            <span className="text-xs text-muted-foreground tabular-nums">{formatNumber(locale, category.count)}</span>
          </Link>
        ),
      )}
    </nav>
  );
};

type PriceGroupProps = { params: ShopParams; facets: PublicFacets; locale: Locale; onApply: (patch: Partial<ShopParams>) => void };

type PriceFieldsProps = { facets: PublicFacets; locale: Locale; priceMin: string; priceMax: string; onMin: (text: string) => void; onMax: (text: string) => void };

/** The two amount fields, with the real lowest and highest price as placeholders. */
const PriceFields = ({ facets, locale, priceMin, priceMax, onMin, onMax }: PriceFieldsProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.shop;
  const placeholder = (amount: string | undefined, fallback: string): string => (amount ? formatNumber(locale, Number(amount)) : fallback);
  return (
    <div className="flex items-center gap-2">
      <Input
        inputMode="decimal"
        dir="ltr"
        aria-label={copy.priceMin}
        placeholder={placeholder(facets.price?.min, copy.priceMin)}
        value={priceMin}
        onChange={(event) => onMin(event.target.value)}
        className="min-h-11"
      />
      <Input
        inputMode="decimal"
        dir="ltr"
        aria-label={copy.priceMax}
        placeholder={placeholder(facets.price?.max, copy.priceMax)}
        value={priceMax}
        onChange={(event) => onMax(event.target.value)}
        className="min-h-11"
      />
    </div>
  );
};

/** Desktop: the range is sent with Apply. Keyed by the chosen range, so removing its chip empties the fields. */
const PriceGroup = ({ params, facets, locale, onApply }: PriceGroupProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.shop;
  const [priceMin, setPriceMin] = useState(params.priceMin);
  const [priceMax, setPriceMax] = useState(params.priceMax);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    onApply({ priceMin: priceMin.trim(), priceMax: priceMax.trim() });
  };

  return (
    <form onSubmit={submit}>
      <fieldset className="flex flex-col gap-2">
        <legend className={GROUP_TITLE}>{copy.price}</legend>
        <PriceFields facets={facets} locale={locale} priceMin={priceMin} priceMax={priceMax} onMin={setPriceMin} onMax={setPriceMax} />
        <Button type="submit" variant="secondary" className="min-h-11 self-start">
          {copy.apply}
        </Button>
      </fieldset>
    </form>
  );
};

type PriceTexts = { priceMin: string; priceMax: string };

/**
 * Phone sheet: every keystroke stages the range (a half-typed amount stages no
 * bound), so "Show N products" and its count always include what is typed.
 * The fields keep what was typed; they reset only when the staged range changes
 * from outside (the sheet's Clear).
 */
const StagedPriceGroup = ({ params, facets, locale, onApply }: PriceGroupProps): ReactNode => {
  const { t } = useI18n();
  const [fields, setFields] = useState<PriceTexts>({ priceMin: params.priceMin, priceMax: params.priceMax });
  const [staged, setStaged] = useState<PriceTexts>({ priceMin: params.priceMin, priceMax: params.priceMax });
  // Adjusting state while rendering (React's pattern for a changed prop): Clear empties the fields.
  if (staged.priceMin !== params.priceMin || staged.priceMax !== params.priceMax) {
    setStaged({ priceMin: params.priceMin, priceMax: params.priceMax });
    setFields({ priceMin: params.priceMin, priceMax: params.priceMax });
  }

  const change = (next: PriceTexts): void => {
    const patch = stagedPrice(next.priceMin, next.priceMax);
    setFields(next);
    setStaged(patch);
    onApply(patch);
  };

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className={GROUP_TITLE}>{t.shop.price}</legend>
      <PriceFields
        facets={facets}
        locale={locale}
        priceMin={fields.priceMin}
        priceMax={fields.priceMax}
        onMin={(priceMin) => change({ ...fields, priceMin })}
        onMax={(priceMax) => change({ ...fields, priceMax })}
      />
    </fieldset>
  );
};
