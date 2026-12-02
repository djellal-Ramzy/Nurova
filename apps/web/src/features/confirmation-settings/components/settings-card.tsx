'use client';

import type { SettingField, SettingsResponse } from '@nuvora/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { QueryError } from '@/features/admin/components/query-error';
import { fill, formatDateTime } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { settingsApi, settingsKeys, type ConfirmationNamespace } from '../api';
import { draftOf, fieldsOf, payloadOf, problemOf, serverFieldErrors, type Draft, type DraftValue } from '../model';

type FieldCopy = { label: string; hint: string };
type SectionCopy = {
  title: string;
  lead: string;
  fields: Readonly<Record<string, FieldCopy>>;
  options?: Readonly<Record<string, Readonly<Record<string, string>>>>;
};

type SettingsCardProps = {
  namespace: ConfirmationNamespace;
  copy: SectionCopy;
  canWrite: boolean;
  /** Fields that cannot be changed right now, with the reason shown above the form. */
  locked?: { keys: readonly string[]; reason: string };
};

/** One settings namespace as a form: inputs, limits and kinds from the shared definitions, copy per section. */
export const SettingsCard = ({ namespace, copy, canWrite, locked }: SettingsCardProps): ReactNode => {
  const settings = useQuery({ queryKey: settingsKeys.namespace(namespace), queryFn: () => settingsApi.get(namespace) });
  return (
    <Card id={namespace}>
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
        <CardDescription>{copy.lead}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {locked ? (
          <Alert>
            <AlertDescription>{locked.reason}</AlertDescription>
          </Alert>
        ) : null}
        {settings.isError ? <QueryError error={settings.error} onRetry={() => void settings.refetch()} /> : null}
        {settings.isPending ? <Skeleton className="h-48 w-full" /> : null}
        {settings.data ? <SettingsForm key={settings.data.updatedAt ?? 'defaults'} namespace={namespace} response={settings.data} copy={copy} canWrite={canWrite} lockedKeys={locked?.keys ?? []} /> : null}
      </CardContent>
    </Card>
  );
};

type SettingsFormProps = { namespace: ConfirmationNamespace; response: SettingsResponse; copy: SectionCopy; canWrite: boolean; lockedKeys: readonly string[] };

const SettingsForm = ({ namespace, response, copy, canWrite, lockedKeys }: SettingsFormProps): ReactNode => {
  const { locale, t } = useI18n();
  const page = t.admin.confirmationSettings;
  const client = useQueryClient();
  const [draft, setDraft] = useState<Draft>(() => draftOf(namespace, response.values as Record<string, unknown>));
  const save = useMutation({
    mutationFn: () => settingsApi.save(namespace, payloadOf(namespace, draft)),
    onSuccess: async () => {
      toast.success(page.saved);
      await client.invalidateQueries({ queryKey: ['settings'] });
    },
    onError: (error) => toast.error(errorMessage(error, t.errors)),
  });
  const fields = fieldsOf(namespace);
  const problems = Object.fromEntries(fields.map(({ key, field }) => [key, problemOf(field, draft[key] ?? '', page)]));
  const fromServer = serverFieldErrors(save.error);
  const valid = Object.values(problems).every((problem) => problem === null);
  const set = (key: string) => (value: DraftValue) => setDraft((current) => ({ ...current, [key]: value }));

  return (
    <div className="flex max-w-xl flex-col gap-5">
      {fields.map(({ key, field }) => (
        <SettingInput
          key={key}
          id={`${namespace}-${key}`}
          field={field}
          copy={copy.fields[key] ?? { label: key, hint: '' }}
          options={copy.options?.[key]}
          value={draft[key] ?? ''}
          onChange={set(key)}
          disabled={!canWrite || lockedKeys.includes(key)}
          error={fromServer[key] ?? problems[key] ?? null}
        />
      ))}
      <p className="text-xs text-muted-foreground">{response.updatedAt ? fill(page.lastSaved, { date: formatDateTime(locale, response.updatedAt) }) : page.defaults}</p>
      {canWrite ? (
        <Button type="button" className="self-start" disabled={!valid || save.isPending} onClick={() => save.mutate()}>
          {page.save}
        </Button>
      ) : null}
    </div>
  );
};

type SettingInputProps = {
  id: string;
  field: SettingField;
  copy: FieldCopy;
  options: Readonly<Record<string, string>> | undefined;
  value: DraftValue;
  onChange: (value: DraftValue) => void;
  disabled: boolean;
  error: string | null;
};

const SettingInput = ({ id, field, copy, options, value, onChange, disabled, error }: SettingInputProps): ReactNode => {
  if (field.kind === 'boolean') {
    return (
      <Field orientation="horizontal">
        <Switch id={id} checked={value === true} onCheckedChange={onChange} disabled={disabled} />
        <div>
          <FieldLabel htmlFor={id}>{copy.label}</FieldLabel>
          {copy.hint ? <FieldDescription>{copy.hint}</FieldDescription> : null}
        </div>
      </Field>
    );
  }
  return (
    <Field>
      <FieldLabel htmlFor={id}>{copy.label}</FieldLabel>
      {field.kind === 'enum' ? (
        <ChoiceSelect id={id} value={String(value)} items={field.values.map((option) => ({ value: option, label: options?.[option] ?? option }))} onChange={onChange} disabled={disabled} />
      ) : (
        <Input id={id} dir="ltr" inputMode={field.kind === 'int' ? 'numeric' : 'decimal'} value={String(value)} onChange={(event) => onChange(event.target.value.trim())} disabled={disabled} aria-invalid={error !== null} />
      )}
      {copy.hint ? <FieldDescription>{copy.hint}</FieldDescription> : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </Field>
  );
};

type ChoiceItem = { value: string; label: string };

const ChoiceSelect = ({ id, value, items, onChange, disabled }: { id: string; value: string; items: readonly ChoiceItem[]; onChange: (value: string) => void; disabled: boolean }): ReactNode => (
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
