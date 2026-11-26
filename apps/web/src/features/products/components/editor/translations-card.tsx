'use client';

import { CONTENT_LOCALES, type ContentLocale } from '@nuvora/validation';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { fill } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { EMPTY_TRANSLATION, type TranslationDraft } from '../../editor/draft';
import { slugify } from '../../editor/slug';
import { MarkdownEditor } from './markdown-editor';

type TranslationsCardProps = {
  value: Record<ContentLocale, TranslationDraft | null>;
  onChange: (locale: ContentLocale, value: TranslationDraft | null) => void;
};

const SHORT_ROWS = 2;

/** Texts per language: Arabic first and required; French and English optional, never copied from Arabic. */
export const TranslationsCard = ({ value, onChange }: TranslationsCardProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.catalog.editor;

  return (
    <Card>
      <CardContent>
        <Tabs defaultValue="ar">
          <TabsList>
            {CONTENT_LOCALES.map((locale) => (
              <TabsTrigger key={locale} value={locale}>
                {copy.languages[locale]}
                {locale === 'ar' ? <span className="ms-1 text-xs text-muted-foreground">({copy.required})</span> : null}
              </TabsTrigger>
            ))}
          </TabsList>
          {CONTENT_LOCALES.map((locale) => {
            const language = copy.languages[locale];
            const fields = value[locale];
            return (
              <TabsContent key={locale} value={locale} className="pt-4">
                {fields ? (
                  <TranslationFields locale={locale} fields={fields} onChange={(next) => onChange(locale, next)} />
                ) : (
                  <div className="flex flex-col items-start gap-3 text-sm text-muted-foreground">
                    <p>{fill(copy.translations.missing, { language })}</p>
                    <Button type="button" variant="outline" onClick={() => onChange(locale, { ...EMPTY_TRANSLATION })}>
                      {fill(copy.translations.add, { language })}
                    </Button>
                  </div>
                )}
                {fields && locale !== 'ar' ? (
                  <Button type="button" variant="ghost" size="sm" className="mt-4 text-destructive" onClick={() => onChange(locale, null)}>
                    {fill(copy.translations.remove, { language })}
                  </Button>
                ) : null}
              </TabsContent>
            );
          })}
        </Tabs>
      </CardContent>
    </Card>
  );
};

type TranslationFieldsProps = { locale: ContentLocale; fields: TranslationDraft; onChange: (value: TranslationDraft) => void };

const TranslationFields = ({ locale, fields, onChange }: TranslationFieldsProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.catalog.editor.translations;
  const dir = locale === 'ar' ? 'rtl' : 'ltr';
  const id = (name: string): string => `product-${locale}-${name}`;
  const set = (patch: Partial<TranslationDraft>): void => onChange({ ...fields, ...patch });
  const suggested = slugify(fields.title);

  return (
    <FieldGroup>
      <Field>
        <FieldLabel htmlFor={id('title')}>{copy.title}</FieldLabel>
        <Input id={id('title')} dir={dir} value={fields.title} onChange={(event) => set({ title: event.target.value })} />
      </Field>
      <Field>
        <FieldLabel htmlFor={id('slug')}>{copy.slug}</FieldLabel>
        <div className="flex gap-2">
          <Input id={id('slug')} dir="ltr" value={fields.slug} onChange={(event) => set({ slug: event.target.value.toLowerCase() })} className="font-mono" />
          <Button type="button" variant="outline" disabled={!suggested || suggested === fields.slug} onClick={() => set({ slug: suggested })}>
            {copy.fromTitle}
          </Button>
        </div>
        <FieldDescription>{copy.slugHint}</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor={id('short')}>{copy.shortDescription}</FieldLabel>
        <Textarea id={id('short')} dir={dir} rows={SHORT_ROWS} value={fields.shortDescription} onChange={(event) => set({ shortDescription: event.target.value })} />
      </Field>
      <Field>
        <FieldLabel htmlFor={id('description')}>{copy.description}</FieldLabel>
        <MarkdownEditor id={id('description')} dir={dir} value={fields.description} onChange={(description) => set({ description })} />
      </Field>
      <Field>
        <FieldLabel htmlFor={id('seo-title')}>{copy.seoTitle}</FieldLabel>
        <Input id={id('seo-title')} dir={dir} value={fields.seoTitle} onChange={(event) => set({ seoTitle: event.target.value })} />
      </Field>
      <Field>
        <FieldLabel htmlFor={id('seo-description')}>{copy.seoDescription}</FieldLabel>
        <Textarea id={id('seo-description')} dir={dir} rows={SHORT_ROWS} value={fields.seoDescription} onChange={(event) => set({ seoDescription: event.target.value })} />
      </Field>
    </FieldGroup>
  );
};
