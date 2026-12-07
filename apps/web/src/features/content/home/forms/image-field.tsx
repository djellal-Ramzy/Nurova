'use client';

import { ImageIcon, ImageUpIcon, Trash2Icon } from 'lucide-react';
import { createContext, use, useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { FieldDescription, FieldError, FieldLegend, FieldSet } from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';
import { CloudImage } from '@/features/shop/components/cloud-image';
import { useI18n } from '@/i18n/i18n-provider';
import { useContentUpload } from '../../query';
import { LocalizedField } from './localized-field';
import { emptyImageAlt, errorsUnder, type FieldErrors, type ImageDraft } from './section-draft';

/** Preview addresses by publicId: the stored ones from the API, plus files uploaded in this sheet. */
export type ImagePreviews = {
  urls: Readonly<Record<string, string>>;
  add: (publicId: string, url: string) => void;
};

export const ImagePreviewsContext = createContext<ImagePreviews>({ urls: {}, add: () => undefined });

const ACCEPTED = 'image/jpeg,image/png,image/webp';

type ImageFieldProps = {
  label: string;
  value: ImageDraft;
  onChange: (next: ImageDraft) => void;
  errors: FieldErrors;
  optional?: boolean;
  readOnly?: boolean;
};

/** Upload, preview, replace or remove one image, with its description in three languages. */
export const ImageField = ({ label, value, onChange, errors, optional = false, readOnly = false }: ImageFieldProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.content;
  const previews = use(ImagePreviewsContext);
  const upload = useContentUpload();
  const input = useRef<HTMLInputElement>(null);
  const [inputKey, setInputKey] = useState(0);
  const id = useId();
  const preview = value ? previews.urls[value.publicId] : undefined;
  const missing = errors[''] ?? errors.publicId;
  const idleLabel = value ? copy.fields.replaceImage : copy.fields.uploadImage;
  const buttonLabel = upload.isPending ? copy.fields.uploading : idleLabel;

  const pick = (file: File | undefined): void => {
    if (!file) return;
    upload.mutate(file, {
      onSuccess: (uploaded) => {
        previews.add(uploaded.publicId, URL.createObjectURL(file));
        onChange({ ...uploaded, alt: value?.alt ?? emptyImageAlt() });
      },
    });
  };

  return (
    <FieldSet className="gap-3">
      <FieldLegend variant="label" className="mb-0 flex items-baseline gap-2">
        {label}
        {optional ? <span className="text-xs font-normal text-muted-foreground">{copy.fields.optional}</span> : null}
      </FieldLegend>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex aspect-[16/10] w-full shrink-0 items-center justify-center overflow-hidden rounded-lg bg-surface-sunken sm:w-48">
          {preview ? (
            <CloudImage src={preview} alt="" fill sizes="192px" className="object-cover" />
          ) : (
            <span className="flex flex-col items-center gap-1 text-xs text-muted-foreground">
              <ImageIcon aria-hidden className="size-6" />
              {value ? value.publicId.split('/').pop() : copy.forms.noImage}
            </span>
          )}
          {upload.isPending ? (
            <span className="absolute inset-0 flex items-center justify-center bg-background/70">
              <Spinner />
            </span>
          ) : null}
        </div>
        {readOnly ? null : (
          <div className="flex flex-wrap gap-2">
            <input
              key={inputKey}
              ref={input}
              id={id}
              type="file"
              accept={ACCEPTED}
              className="sr-only"
              tabIndex={-1}
              onChange={(event) => {
                pick(event.target.files?.[0]);
                // A fresh input lets the same file be picked again after a failed upload.
                setInputKey((key) => key + 1);
              }}
            />
            <Button type="button" variant="outline" disabled={upload.isPending} onClick={() => input.current?.click()}>
              <ImageUpIcon data-icon="inline-start" aria-hidden />
              {buttonLabel}
            </Button>
            {value ? (
              <Button type="button" variant="ghost" onClick={() => onChange(null)} className="text-destructive hover:text-destructive">
                <Trash2Icon data-icon="inline-start" aria-hidden />
                {copy.fields.removeImage}
              </Button>
            ) : null}
          </div>
        )}
      </div>
      <FieldDescription>{copy.forms.imageHelp}</FieldDescription>
      {missing ? <FieldError>{missing}</FieldError> : null}
      {value ? (
        <LocalizedField
          label={copy.fields.imageAlt}
          value={value.alt}
          onChange={(alt) => onChange({ ...value, alt })}
          errors={errorsUnder(errors, 'alt')}
          readOnly={readOnly}
        />
      ) : null}
    </FieldSet>
  );
};
