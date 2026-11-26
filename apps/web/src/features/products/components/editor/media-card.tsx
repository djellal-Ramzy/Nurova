'use client';

import type { AdminMedia, AdminProduct } from '@nuvora/contracts';
import { ArrowDownIcon, ArrowUpIcon, FilmIcon, StarIcon, Trash2Icon, UploadIcon } from 'lucide-react';
import Image from 'next/image';
import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/feedback/confirm-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { fill } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { attachMedia, deleteMedia, reorderMedia, signUpload, updateMedia, uploadToStorage } from '../../editor/api';

const ACCEPT = 'image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm';
const PREVIEW_SIZE = 96;
const ALT_LOCALES = ['ar', 'fr', 'en'] as const;
type AltField = 'altAr' | 'altFr' | 'altEn';
const ALT_FIELD: Readonly<Record<(typeof ALT_LOCALES)[number], AltField>> = { ar: 'altAr', fr: 'altFr', en: 'altEn' };

type MediaCardProps = {
  productId: string | null;
  media: readonly AdminMedia[];
  onProduct: (product: AdminProduct) => void;
  /** Called after a deletion, which answers without the product. */
  onRemoved: () => void;
};

const move = (ids: readonly string[], from: number, to: number): string[] => {
  const next = [...ids];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};

/** Product images and videos: uploaded straight to Cloudinary, then attached and ordered (the first is the main one). */
export const MediaCard = ({ productId, media, onProduct, onRemoved }: MediaCardProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.catalog.editor.media;
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const [removing, setRemoving] = useState<AdminMedia | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    try {
      await work();
    } catch (error: unknown) {
      toast.error(errorMessage(error, t.errors));
    } finally {
      setBusy(false);
    }
  };

  const upload = async (files: readonly File[]): Promise<void> => {
    if (!productId) return;
    await files.reduce<Promise<void>>(async (previous, file) => {
      await previous;
      setUploading(file.name);
      try {
        const signature = await signUpload(file.type.startsWith('video/') ? 'video' : 'image');
        await uploadToStorage(signature, file);
        onProduct(await attachMedia(productId, signature.publicId));
        toast.success(fill(copy.uploaded, { name: file.name }));
      } catch (error: unknown) {
        toast.error(`${file.name}: ${errorMessage(error, t.errors)}`);
      }
    }, Promise.resolve());
    setUploading(null);
  };

  const reorder = (from: number, to: number): void => {
    if (!productId || from === to || to < 0 || to >= media.length) return;
    void run(async () =>
      onProduct(
        await reorderMedia(
          productId,
          move(
            media.map((item) => item.id),
            from,
            to,
          ),
        ),
      ),
    );
  };

  const onDrop = (event: DragEvent, to: number): void => {
    event.preventDefault();
    if (dragged !== null) reorder(dragged, to);
    setDragged(null);
  };

  if (!productId) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{copy.title}</CardTitle>
          <CardDescription>{copy.saveFirst}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
        <CardDescription>{copy.hint}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {media.length === 0 ? <p className="text-sm text-muted-foreground">{copy.empty}</p> : null}
        <ol className="flex flex-col gap-3">
          {media.map((item, index) => (
            <li
              key={item.id}
              draggable
              onDragStart={() => setDragged(index)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => onDrop(event, index)}
              className="flex flex-wrap items-start gap-3 rounded-lg border p-2 data-[dragging=true]:opacity-50"
              data-dragging={dragged === index}
            >
              <div className="relative size-24 shrink-0 overflow-hidden rounded-md bg-muted outline outline-1 -outline-offset-1 outline-black/10">
                <Image src={item.urls.poster ?? item.urls.thumbnail} alt={item.altAr ?? ''} width={PREVIEW_SIZE} height={PREVIEW_SIZE} unoptimized className="size-full object-cover" />
                {item.kind === 'video' ? <FilmIcon aria-label={copy.video} className="absolute end-1 top-1 size-4 text-white drop-shadow" /> : null}
              </div>
              <div className="flex min-w-48 flex-1 flex-col gap-2">
                {ALT_LOCALES.map((altLocale) => (
                  <AltInput key={altLocale} media={item} locale={altLocale} onSave={(text) => run(async () => onProduct(await updateMedia(item.id, { [ALT_FIELD[altLocale]]: text || null })))} />
                ))}
              </div>
              <div className="flex flex-col items-end gap-1">
                {index === 0 ? (
                  <Badge>{copy.main}</Badge>
                ) : (
                  <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => run(async () => onProduct(await updateMedia(item.id, { featured: true })))}>
                    <StarIcon data-icon="inline-start" />
                    {copy.makeMain}
                  </Button>
                )}
                <span className="flex gap-1">
                  <Button type="button" size="icon-sm" variant="ghost" aria-label={copy.moveUp} disabled={busy || index === 0} onClick={() => reorder(index, index - 1)}>
                    <ArrowUpIcon />
                  </Button>
                  <Button type="button" size="icon-sm" variant="ghost" aria-label={copy.moveDown} disabled={busy || index === media.length - 1} onClick={() => reorder(index, index + 1)}>
                    <ArrowDownIcon />
                  </Button>
                  <Button type="button" size="icon-sm" variant="ghost" className="text-destructive" aria-label={copy.remove} disabled={busy} onClick={() => setRemoving(item)}>
                    <Trash2Icon />
                  </Button>
                </span>
              </div>
            </li>
          ))}
        </ol>
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          multiple
          hidden
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            // Lets the same file be chosen again after a failed upload.
            if (input.current) input.current.value = '';
            void upload(files);
          }}
        />
        <Button type="button" variant="outline" className="self-start" disabled={uploading !== null} onClick={() => input.current?.click()}>
          {uploading ? <Spinner data-icon="inline-start" /> : <UploadIcon data-icon="inline-start" />}
          {uploading ? fill(copy.uploading, { name: uploading }) : copy.add}
        </Button>
      </CardContent>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={copy.remove}
        description={copy.removeConfirm}
        confirmLabel={copy.remove}
        destructive
        isPending={busy}
        onConfirm={() =>
          removing &&
          void run(async () => {
            await deleteMedia(removing.id);
            setRemoving(null);
            onRemoved();
          })
        }
      />
    </Card>
  );
};

type AltInputProps = { media: AdminMedia; locale: (typeof ALT_LOCALES)[number]; onSave: (text: string) => Promise<void> };

/** Saved when the field loses focus, if it changed. */
const AltInput = ({ media, locale, onSave }: AltInputProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.catalog.editor;
  const saved = media[ALT_FIELD[locale]] ?? '';
  const [text, setText] = useState(saved);
  return (
    <Input
      dir={locale === 'ar' ? 'rtl' : 'ltr'}
      className="h-8"
      aria-label={fill(copy.media.alt, { language: copy.languages[locale] })}
      placeholder={fill(copy.media.alt, { language: copy.languages[locale] })}
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => text.trim() !== saved && void onSave(text.trim())}
    />
  );
};
