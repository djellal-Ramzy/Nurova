'use client';

import type { AdminPage } from '@nuvora/contracts';
import { CONTENT_LOCALES, PAGE_LIMITS, PAGE_ROUTE, type ContentLocale, type PageKey } from '@nuvora/validation';
import { ArrowLeftIcon, CircleAlertIcon, ExternalLinkIcon, InfoIcon } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { MarkdownView } from '@/components/shared/markdown-view';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { QueryError } from '@/features/admin/components/query-error';
import { usePermission } from '@/features/auth/use-session';
import { MarkdownEditor } from '@/features/products/components/editor/markdown-editor';
import { localizePath } from '@/i18n/config';
import { fill } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { cn } from '@/lib/utils';
import { usePage, useSavePage } from '../query';
import {
  canPublish,
  draftIssues,
  hasIssues,
  isDraftDirty,
  toPageDraft,
  toSaveInput,
  type DraftIssues,
  type FieldIssue,
  type PageDraft,
  type PageField,
  type TranslationDraft,
} from './page-draft';

type PagesCopy = ReturnType<typeof useI18n>['t']['admin']['content']['pages'];

type PageEditorProps = {
  pageKey: PageKey;
  /** The built-in copy as Markdown, used when the page has never been saved. */
  defaults: AdminPage['translations'];
};

const SEO_DESCRIPTION_ROWS = 3;

const helpFor = (key: PageKey, copy: PagesCopy): string => {
  if (key === 'faq') return copy.help.faq;
  if (key === 'contact') return copy.help.contact;
  return copy.help.prose;
};

const issueMessage = (issue: FieldIssue, copy: PagesCopy): string =>
  issue.kind === 'required' ? copy.required : fill(copy.tooLong, { max: issue.max });

/** Loads the page, then mounts the form keyed by the saved version so a save restarts it from the server's state. */
export const PageEditor = ({ pageKey, defaults }: PageEditorProps): ReactNode => {
  const page = usePage(pageKey);
  if (page.isPending) return <Skeleton className="h-160 w-full rounded-xl" />;
  if (page.error) return <QueryError error={page.error} onRetry={() => void page.refetch()} />;
  return <PageEditorForm key={page.data.updatedAt ?? 'built-in'} page={page.data} defaults={defaults} />;
};

const PageEditorForm = ({ page, defaults }: { page: AdminPage; defaults: AdminPage['translations'] }): ReactNode => {
  const { locale, t } = useI18n();
  const content = t.admin.content;
  const copy = content.pages;
  const canWrite = usePermission('content.write');
  const save = useSavePage(page.key);
  const [saved] = useState(() => toPageDraft(page, defaults));
  const [draft, setDraft] = useState(saved);
  const [tab, setTab] = useState<ContentLocale>('ar');
  const [showIssues, setShowIssues] = useState(false);

  const dirty = isDraftDirty(draft, saved);
  const issues = draftIssues(draft);
  const visibleIssues: DraftIssues = showIssues ? issues : {};
  const publishable = canPublish(draft);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event: BeforeUnloadEvent): void => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const leave = (event: MouseEvent): void => {
    if (dirty && !window.confirm(content.unsaved)) event.preventDefault();
  };

  const setTranslation = (language: ContentLocale, fields: TranslationDraft): void =>
    setDraft((previous) => ({ ...previous, translations: { ...previous.translations, [language]: fields } }));

  const submit = (): void => {
    if (hasIssues(issues)) {
      setShowIssues(true);
      const first = CONTENT_LOCALES.find((language) => issues[language]);
      if (first) setTab(first);
      return;
    }
    save.mutate(toSaveInput(draft));
  };

  const listHref = localizePath(locale, '/admin/content/pages');

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Button variant="ghost" size="icon" aria-label={copy.back} render={<Link href={listHref} onClick={leave} />} nativeButton={false}>
            <ArrowLeftIcon className="rtl:rotate-180" />
          </Button>
          <h1 className="type-h1 truncate">{copy.names[page.key]}</h1>
          {dirty ? <Badge variant="outline">{copy.unsavedBadge}</Badge> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {page.isActive ? (
            <Button
              variant="outline"
              render={<a href={localizePath(locale, `/${PAGE_ROUTE[page.key]}`)} target="_blank" rel="noreferrer" />}
              nativeButton={false}
            >
              {content.viewOnStore}
              <ExternalLinkIcon data-icon="inline-end" aria-hidden />
            </Button>
          ) : null}
          {canWrite ? (
            <Button type="button" disabled={save.isPending} onClick={submit}>
              {save.isPending ? <Spinner data-icon="inline-start" /> : null}
              {save.isPending ? copy.saving : copy.save}
            </Button>
          ) : null}
        </div>
      </div>

      {canWrite ? null : (
        <Alert>
          <InfoIcon aria-hidden />
          <AlertDescription>{content.readOnly}</AlertDescription>
        </Alert>
      )}
      {hasIssues(visibleIssues) ? (
        <Alert variant="destructive" role="alert">
          <CircleAlertIcon aria-hidden />
          <AlertDescription>{copy.fixErrors}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Card className="min-w-0">
          <CardContent>
            <Tabs value={tab} onValueChange={(value: ContentLocale) => setTab(value)}>
              <TabsList>
                {CONTENT_LOCALES.map((language) => (
                  <TabsTrigger key={language} value={language}>
                    {content.languages[language]}
                    {visibleIssues[language] ? <CircleAlertIcon aria-label={copy.fixErrors} className="size-3.5 text-destructive" /> : null}
                  </TabsTrigger>
                ))}
              </TabsList>
              <p className="mt-3 text-xs text-muted-foreground">{content.arabicRequired}</p>
              {CONTENT_LOCALES.map((language) => (
                <TabsContent key={language} value={language} className="pt-4">
                  <TranslationFields
                    pageKey={page.key}
                    language={language}
                    fields={draft.translations[language]}
                    issues={visibleIssues[language] ?? {}}
                    readOnly={!canWrite}
                    onChange={(fields) => setTranslation(language, fields)}
                  />
                </TabsContent>
              ))}
            </Tabs>
          </CardContent>
        </Card>

        <div className="flex flex-col gap-6">
          <PublishCard draft={draft} publishable={publishable} disabled={!canWrite} onChange={(isActive) => setDraft((previous) => ({ ...previous, isActive }))} />
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm">
                <InfoIcon aria-hidden className="size-4 text-muted-foreground" />
                {copy.helpTitle}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">{helpFor(page.key, copy)}</p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
};

type PublishCardProps = { draft: PageDraft; publishable: boolean; disabled: boolean; onChange: (isActive: boolean) => void };

/** Off and explained until the Arabic title and text exist: a published page always has Arabic. */
const PublishCard = ({ draft, publishable, disabled, onChange }: PublishCardProps): ReactNode => {
  const copy = useI18n().t.admin.content.pages;
  return (
    <Card>
      <CardContent>
        <Field orientation="horizontal">
          <FieldContent>
            <FieldLabel htmlFor="page-published">{copy.publish}</FieldLabel>
            {publishable ? null : <FieldDescription>{copy.publishHelp}</FieldDescription>}
          </FieldContent>
          <Switch id="page-published" checked={draft.isActive && publishable} disabled={disabled || !publishable} onCheckedChange={onChange} />
        </Field>
      </CardContent>
    </Card>
  );
};

type TranslationFieldsProps = {
  pageKey: PageKey;
  language: ContentLocale;
  fields: TranslationDraft;
  issues: Partial<Record<PageField, FieldIssue>>;
  readOnly: boolean;
  onChange: (fields: TranslationDraft) => void;
};

const TranslationFields = ({ pageKey, language, fields, issues, readOnly, onChange }: TranslationFieldsProps): ReactNode => {
  const content = useI18n().t.admin.content;
  const copy = content.pages;
  const dir = language === 'ar' ? 'rtl' : 'ltr';
  const id = (name: PageField): string => `page-${pageKey}-${language}-${name}`;
  const set = (patch: Partial<TranslationDraft>): void => onChange({ ...fields, ...patch });

  const error = (name: PageField): ReactNode => {
    const issue = issues[name];
    return issue ? <FieldError id={`${id(name)}-error`}>{issueMessage(issue, copy)}</FieldError> : null;
  };

  /** Characters used against the limit, turning red past it. */
  const counter = (name: 'seoTitle' | 'seoDescription'): ReactNode => {
    const count = fields[name].trim().length;
    return (
      <FieldDescription className={cn('tabular-nums', count > PAGE_LIMITS[name] && 'text-destructive')}>
        {fill(copy.counter, { count, max: PAGE_LIMITS[name] })}
      </FieldDescription>
    );
  };

  const invalid = (name: PageField): { 'aria-invalid'?: true; 'aria-describedby'?: string } =>
    issues[name] ? { 'aria-invalid': true, 'aria-describedby': `${id(name)}-error` } : {};

  return (
    <FieldGroup>
      <Field data-invalid={issues.title ? true : undefined}>
        <FieldLabel htmlFor={id('title')}>{content.fields.title}</FieldLabel>
        <Input id={id('title')} dir={dir} readOnly={readOnly} value={fields.title} onChange={(event) => set({ title: event.target.value })} {...invalid('title')} />
        {error('title')}
      </Field>

      <Field data-invalid={issues.body ? true : undefined}>
        <FieldLabel htmlFor={id('body')}>{content.fields.body}</FieldLabel>
        {readOnly ? (
          <div dir={dir} className="min-h-48 rounded-lg border bg-muted/30 p-3 text-sm">
            {fields.body.trim() ? <MarkdownView source={fields.body} /> : <span className="text-muted-foreground">—</span>}
          </div>
        ) : (
          <MarkdownEditor id={id('body')} dir={dir} value={fields.body} onChange={(body) => set({ body })} />
        )}
        {error('body')}
      </Field>

      <Field data-invalid={issues.seoTitle ? true : undefined}>
        <FieldLabel htmlFor={id('seoTitle')}>{copy.seoTitle}</FieldLabel>
        <Input id={id('seoTitle')} dir={dir} readOnly={readOnly} value={fields.seoTitle} onChange={(event) => set({ seoTitle: event.target.value })} {...invalid('seoTitle')} />
        {counter('seoTitle')}
        {error('seoTitle')}
      </Field>

      <Field data-invalid={issues.seoDescription ? true : undefined}>
        <FieldLabel htmlFor={id('seoDescription')}>{copy.seoDescription}</FieldLabel>
        <Textarea
          id={id('seoDescription')}
          dir={dir}
          rows={SEO_DESCRIPTION_ROWS}
          readOnly={readOnly}
          value={fields.seoDescription}
          onChange={(event) => set({ seoDescription: event.target.value })}
          {...invalid('seoDescription')}
        />
        {counter('seoDescription')}
        {error('seoDescription')}
      </Field>
    </FieldGroup>
  );
};
