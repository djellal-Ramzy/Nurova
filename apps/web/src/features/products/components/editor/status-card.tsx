'use client';

import type { AdminProduct, AttributeDefinitionView } from '@nuvora/contracts';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/feedback/confirm-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useCurrentUser } from '@/features/auth/use-session';
import { fill, formatDate } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { ApiError } from '@/services/api/api-error';
import { productActions } from '../../access';
import { archiveProduct, deleteProduct, publishProduct } from '../../editor/api';
import { publishProblems } from '../../editor/publish';

type StatusCardProps = {
  product: AdminProduct;
  attributes: readonly AttributeDefinitionView[];
  dirty: boolean;
  onProduct: (product: AdminProduct) => void;
  onDeleted: () => void;
};

/** Publishing, unpublishing and deleting; lists what still blocks publication. */
export const StatusCard = ({ product, attributes, dirty, onProduct, onDeleted }: StatusCardProps): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.catalog.editor.status;
  const statuses = t.admin.catalog.products.statuses;
  const actions = productActions(useCurrentUser());
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const run = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    try {
      await work();
    } catch (error: unknown) {
      if (error instanceof ApiError && error.code === 'publish_requirements') {
        const labels = new Map(attributes.map((attribute) => [attribute.code, attribute.labelAr]));
        setProblems(publishProblems(error.listExtra('missing'), copy.requirements, labels));
      } else {
        toast.error(errorMessage(error, t.errors));
      }
    } finally {
      setBusy(false);
    }
  };

  const publish = (): Promise<void> =>
    run(async () => {
      onProduct(await publishProduct(product.id));
      setProblems([]);
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2">
          {copy.title}
          <Badge variant={product.status === 'active' ? 'default' : 'secondary'}>{statuses[product.status]}</Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {product.publishedAt && product.status === 'active' ? <p className="text-muted-foreground">{fill(copy.publishedOn, { date: formatDate(locale, product.publishedAt) })}</p> : null}
        {problems.length > 0 ? (
          <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3">
            <p className="font-medium">{copy.blocked}</p>
            <ul className="mt-1 list-disc ps-5">
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {actions.publish ? (
          <div className="flex flex-wrap gap-2">
            {product.status === 'active' ? (
              <Button type="button" variant="outline" disabled={busy} onClick={() => run(async () => onProduct(await archiveProduct(product.id)))}>
                {copy.unpublish}
              </Button>
            ) : (
              <Button type="button" disabled={busy || dirty} onClick={() => void publish()}>
                {copy.publish}
              </Button>
            )}
          </div>
        ) : null}
        {dirty && product.status !== 'active' && actions.publish ? <p className="text-xs text-muted-foreground">{copy.saveFirst}</p> : null}
        {actions.remove ? (
          <Button type="button" variant="ghost" className="self-start text-destructive" disabled={busy} onClick={() => setConfirmDelete(true)}>
            {copy.delete}
          </Button>
        ) : null}
      </CardContent>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={copy.delete}
        description={copy.deleteConfirm}
        confirmLabel={copy.delete}
        destructive
        isPending={busy}
        onConfirm={() =>
          void run(async () => {
            await deleteProduct(product.id);
            toast.success(copy.deleted);
            setConfirmDelete(false);
            onDeleted();
          })
        }
      />
    </Card>
  );
};
