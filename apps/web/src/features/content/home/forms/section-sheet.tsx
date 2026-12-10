'use client';

import type { AdminSection } from '@nuvora/contracts';
import type { SectionKind } from '@nuvora/validation';
import { CircleAlertIcon } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/feedback/confirm-dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { fill } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { ApiError } from '@/services/api/api-error';
import { useCreateSection, useUpdateSection } from '../../query';
import { BannerForm } from './banner-form';
import { CampaignSpotlightForm } from './campaign-spotlight-form';
import { CategoriesForm } from './categories-form';
import { CollectionsForm } from './collections-form';
import { HelpCtaForm } from './help-cta-form';
import { HeroForm } from './hero-form';
import { ImagePreviewsContext } from './image-field';
import { NewArrivalsForm } from './new-arrivals-form';
import { ProductRailForm } from './product-rail-form';
import { PromisesForm } from './promises-form';
import {
  emptyConfig,
  issuesToFieldErrors,
  toConfig,
  toDraft,
  validateDraft,
  type DraftIssue,
  type FieldErrors,
  type SectionDraft,
  type SectionFormProps,
} from './section-draft';
import { StepsForm } from './steps-form';

/** What the sheet edits: a new section of a kind, or an existing one. */
export type SheetTarget = { mode: 'create'; kind: SectionKind } | { mode: 'edit'; section: AdminSection };

type AnyForm = (props: SectionFormProps<SectionKind>) => ReactNode;

const FORMS: { [K in SectionKind]: (props: SectionFormProps<K>) => ReactNode } = {
  hero: HeroForm,
  collections: CollectionsForm,
  categories: CategoriesForm,
  new_arrivals: NewArrivalsForm,
  steps: StepsForm,
  promises: PromisesForm,
  help_cta: HelpCtaForm,
  banner: BannerForm,
  campaign_spotlight: CampaignSpotlightForm,
  product_rail: ProductRailForm,
};

/** `datetime-local` works in local time without a zone; the API stores ISO instants. */
const LOCAL_DATETIME_LENGTH = 16;
const MS_PER_MINUTE = 60_000;
const toLocalInput = (iso: string | null): string => {
  if (!iso) return '';
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * MS_PER_MINUTE).toISOString().slice(0, LOCAL_DATETIME_LENGTH);
};
const toIso = (local: string): string | null => (local ? new Date(local).toISOString() : null);

const isIssue = (value: unknown): value is DraftIssue =>
  typeof value === 'object' && value !== null && typeof (value as { path?: unknown }).path === 'string';

const kindOf = (target: SheetTarget): SectionKind => (target.mode === 'create' ? target.kind : target.section.kind);

type SheetBodyProps = {
  target: SheetTarget;
  /** After a successful save. */
  onClose: () => void;
  /** Cancel: asks first when something changed. */
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
  canWrite: boolean;
};

const SheetBody = ({ target, onClose, onCancel, onDirtyChange, canWrite }: SheetBodyProps): ReactNode => {
  const { t } = useI18n();
  const content = t.admin.content;
  const copy = content.forms;
  const kind = kindOf(target);
  const section = target.mode === 'edit' ? target.section : null;
  const [initial] = useState(() => ({
    draft: section ? toDraft(kind, section.config) : emptyConfig(kind),
    startsAt: toLocalInput(section?.startsAt ?? null),
    endsAt: toLocalInput(section?.endsAt ?? null),
  }));
  const [draft, setDraft] = useState<SectionDraft>(initial.draft);
  const [startsAt, setStartsAt] = useState(initial.startsAt);
  const [endsAt, setEndsAt] = useState(initial.endsAt);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [previews, setPreviews] = useState<Record<string, string>>(section?.imageUrls ?? {});
  const create = useCreateSection({ silentErrors: true });
  const update = useUpdateSection({ silentErrors: true });
  const saving = create.isPending || update.isPending;
  const Form = FORMS[kind] as AnyForm;

  const dirty = JSON.stringify({ draft, startsAt, endsAt }) !== JSON.stringify(initial);
  const change = <T,>(set: (value: T) => void) => (value: T): void => {
    set(value);
    onDirtyChange(true);
  };

  const scheduleError = startsAt && endsAt && new Date(endsAt) <= new Date(startsAt) ? t.errors.codes.invalid_schedule : null;

  const onFailure = (error: Error): void => {
    const issues = error instanceof ApiError && error.code === 'invalid_section' ? error.extras.issues : null;
    if (Array.isArray(issues)) {
      setErrors(issuesToFieldErrors(issues.filter(isIssue), copy));
      return;
    }
    toast.error(errorMessage(error, t.errors));
  };

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const found = validateDraft(kind, draft, copy);
    setErrors(found);
    if (Object.keys(found).length > 0 || scheduleError) return;
    const config = toConfig(kind, draft);
    const done = { onSuccess: onClose, onError: onFailure };
    if (section) {
      update.mutate({ id: section.id, input: { config, startsAt: toIso(startsAt), endsAt: toIso(endsAt) } }, done);
      return;
    }
    create.mutate({ kind, config, startsAt: toIso(startsAt) ?? undefined, endsAt: toIso(endsAt) ?? undefined }, done);
  };

  const hasErrors = Object.keys(errors).length > 0;

  return (
    <ImagePreviewsContext value={{ urls: previews, add: (publicId, url) => setPreviews((current) => ({ ...current, [publicId]: url })) }}>
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
        <SheetHeader className="border-b pe-12">
          <SheetTitle>{fill(section ? copy.editTitle : copy.newTitle, { kind: content.kinds[kind].name })}</SheetTitle>
          <SheetDescription>{content.kinds[kind].description}</SheetDescription>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-4">
          <p className="text-sm text-muted-foreground">{copy.lead}</p>
          {hasErrors ? (
            <Alert variant="destructive" role="alert">
              <CircleAlertIcon aria-hidden />
              <AlertDescription>{copy.fixErrors}</AlertDescription>
            </Alert>
          ) : null}
          <FieldGroup className="gap-6">
            <Form value={draft} onChange={change(setDraft)} errors={errors} readOnly={!canWrite} />
          </FieldGroup>
          <FieldSet className="gap-3 rounded-lg border p-3">
            <FieldLegend className="px-1">{content.home.schedule}</FieldLegend>
            <FieldDescription>{content.home.scheduleHelp}</FieldDescription>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field className="gap-1">
                <FieldLabel htmlFor="section-starts-at">{content.home.startsAt}</FieldLabel>
                <Input id="section-starts-at" type="datetime-local" dir="ltr" value={startsAt} readOnly={!canWrite} onChange={(event) => change(setStartsAt)(event.target.value)} />
              </Field>
              <Field data-invalid={scheduleError ? true : undefined} className="gap-1">
                <FieldLabel htmlFor="section-ends-at">{content.home.endsAt}</FieldLabel>
                <Input
                  id="section-ends-at"
                  type="datetime-local"
                  dir="ltr"
                  value={endsAt}
                  readOnly={!canWrite}
                  aria-invalid={scheduleError ? true : undefined}
                  onChange={(event) => change(setEndsAt)(event.target.value)}
                />
                {scheduleError ? <FieldError>{scheduleError}</FieldError> : null}
              </Field>
            </div>
          </FieldSet>
        </div>
        <SheetFooter className="flex-row justify-end gap-2 border-t">
          <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
            {copy.cancel}
          </Button>
          {canWrite ? (
            <Button type="submit" disabled={saving || !dirty}>
              {saving ? <Spinner data-icon="inline-start" /> : null}
              {saving ? copy.saving : copy.save}
            </Button>
          ) : null}
        </SheetFooter>
      </form>
    </ImagePreviewsContext>
  );
};

type SectionSheetProps = { target: SheetTarget | null; onClose: () => void; canWrite: boolean };

/**
 * The editor of one homepage section, in a side sheet. Closing with unsaved
 * changes asks first; the body remounts per target so every opening starts clean.
 */
export const SectionSheet = ({ target, onClose, canWrite }: SectionSheetProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.content.forms;
  const [dirty, setDirty] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const close = (): void => {
    setDirty(false);
    setConfirming(false);
    onClose();
  };
  const requestClose = (): void => {
    if (dirty) setConfirming(true);
    else close();
  };
  const bodyKey = target ? `${target.mode}:${target.mode === 'edit' ? target.section.id : target.kind}` : 'none';

  return (
    <>
      <Sheet
        open={target !== null}
        onOpenChange={(open) => {
          if (!open) requestClose();
        }}
      >
        <SheetContent side="right" className="gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-2xl">
          {target ? <SheetBody key={bodyKey} target={target} onClose={close} onCancel={requestClose} onDirtyChange={setDirty} canWrite={canWrite} /> : null}
        </SheetContent>
      </Sheet>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={copy.discardTitle}
        description={copy.discardBody}
        confirmLabel={copy.discard}
        destructive
        isPending={false}
        onConfirm={close}
      />
    </>
  );
};
