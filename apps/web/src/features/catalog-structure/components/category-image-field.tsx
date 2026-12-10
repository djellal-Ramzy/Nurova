'use client';

import type { CategoryNode } from '@nuvora/contracts';
import { useMutation } from '@tanstack/react-query';
import { ImageIcon, ImageUpIcon, Trash2Icon } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { FieldDescription, FieldLegend, FieldSet } from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';
import { uploadToStorage } from '@/features/products/editor/api';
import { CloudImage } from '@/features/shop/components/cloud-image';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { clearCategoryImage, setCategoryImage, signCategoryImage } from '../api';

const ACCEPTED = 'image/jpeg,image/png,image/webp';

type CategoryImageFieldProps = {
  category: CategoryNode;
  /** Called after the picture changed, so the list shows it. */
  onChanged: () => void;
};

/** Sign, upload straight to storage, then attach the verified upload. */
const uploadCategoryImage = async (categoryId: string, file: File): Promise<CategoryNode> => {
  const signature = await signCategoryImage();
  await uploadToStorage(signature, file);
  return setCategoryImage(categoryId, signature.publicId);
};

/**
 * A category's picture, saved as soon as it is chosen or removed (apart from
 * the dialog's Save, which only covers names and visibility).
 */
export const CategoryImageField = ({ category, onChanged }: CategoryImageFieldProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.catalog.categories;
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [imageUrl, setImageUrl] = useState(category.imageUrl);

  const settle = (message: string) => (node: CategoryNode): void => {
    setImageUrl(node.imageUrl);
    toast.success(message);
    onChanged();
  };
  const onError = (error: unknown): void => void toast.error(errorMessage(error, t.errors));

  const upload = useMutation({ mutationFn: (file: File) => uploadCategoryImage(category.id, file), onSuccess: settle(copy.imageSaved), onError });
  const remove = useMutation({ mutationFn: () => clearCategoryImage(category.id), onSuccess: settle(copy.imageRemoved), onError });
  const busy = upload.isPending || remove.isPending;

  return (
    <FieldSet className="gap-2 rounded-lg border p-3">
      <FieldLegend variant="label" className="mb-0 px-1">
        {copy.image}
      </FieldLegend>
      <div className="flex flex-wrap items-center gap-3">
        <span className="relative flex aspect-[4/3] w-32 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted">
          {imageUrl ? <CloudImage src={imageUrl} alt="" fill sizes="128px" className="object-cover" /> : <ImageIcon aria-hidden className="size-6 text-muted-foreground" />}
          {busy ? (
            <span className="absolute inset-0 flex items-center justify-center bg-background/60">
              <Spinner />
            </span>
          ) : null}
        </span>
        <div className="flex flex-wrap gap-2">
          <input
            ref={input}
            id={id}
            type="file"
            accept={ACCEPTED}
            className="sr-only"
            tabIndex={-1}
            onChange={(event) => {
              const file = event.target.files?.[0];
              // Cleared so choosing the same file again still fires a change.
              if (input.current) input.current.value = '';
              if (file) upload.mutate(file);
            }}
          />
          <Button type="button" variant="outline" size="sm" disabled={busy} aria-describedby={`${id}-help`} onClick={() => input.current?.click()}>
            <ImageUpIcon data-icon="inline-start" aria-hidden />
            {imageUrl ? copy.imageReplace : copy.imageUpload}
          </Button>
          {imageUrl ? (
            <Button type="button" variant="ghost" size="sm" className="text-destructive" disabled={busy} onClick={() => remove.mutate()}>
              <Trash2Icon data-icon="inline-start" aria-hidden />
              {copy.imageRemove}
            </Button>
          ) : null}
        </div>
      </div>
      <FieldDescription id={`${id}-help`}>{copy.imageHelp}</FieldDescription>
    </FieldSet>
  );
};
