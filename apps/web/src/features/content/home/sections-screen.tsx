'use client';

import type { AdminSection } from '@nuvora/contracts';
import type { SectionKind } from '@nuvora/validation';
import { LayoutTemplateIcon, PlusIcon } from 'lucide-react';
import { AnimatePresence, MotionConfig, Reorder } from 'motion/react';
import { useRef, useState, type ReactNode } from 'react';
import { ConfirmDialog } from '@/components/feedback/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { QueryError } from '@/features/admin/components/query-error';
import { usePermission } from '@/features/auth/use-session';
import { fill } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import type { CreateSectionInput } from '../api';
import { ContentNav } from '../content-nav';
import { useCampaignOptions, useCategoryOptions, useDeleteSection, useImportSections, useReorderSections, useSections, useUpdateSection } from '../query';
import { withCatalogTiles } from './default-sections';
import { SectionSheet, type SheetTarget } from './forms/section-sheet';
import { KindGallery } from './kind-gallery';
import { SectionRow } from './section-row';
import { sectionHeadline } from './section-status';

const SKELETON_ROWS = 4;
const SKELETON_KEYS = Array.from({ length: SKELETON_ROWS }, (_, index) => index);

const moveItem = <T,>(items: readonly T[], from: number, to: number): T[] => {
  const next = [...items];
  const [moved] = next.splice(from, 1);
  if (moved !== undefined) next.splice(to, 0, moved);
  return next;
};

const sameOrder = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((id, index) => id === b[index]);

type SectionListProps = {
  sections: AdminSection[];
  canWrite: boolean;
  onEdit: (section: AdminSection) => void;
  onDelete: (section: AdminSection) => void;
};

/**
 * The ordered rows. The order lives here while dragging and is saved once on
 * release; it follows the server again whenever the sections change.
 */
const SectionList = ({ sections, canWrite, onEdit, onDelete }: SectionListProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.content.home;
  const serverOrder = sections.map((section) => section.id);
  const [order, setOrder] = useState(serverOrder);
  const [syncedOrder, setSyncedOrder] = useState(serverOrder);
  if (!sameOrder(syncedOrder, serverOrder)) {
    setSyncedOrder(serverOrder);
    setOrder(serverOrder);
  }
  // The drag end handler must read the order the drag produced, not the one it started with.
  const dragOrder = useRef<string[]>([]);
  const [announcement, setAnnouncement] = useState('');
  const { data: campaigns = [] } = useCampaignOptions();
  const reorder = useReorderSections();
  const update = useUpdateSection();
  const [now] = useState(() => new Date());
  const byId = new Map(sections.map((section) => [section.id, section]));
  const busy = reorder.isPending || update.isPending;

  const save = (next: string[]): void => {
    if (sameOrder(next, serverOrder)) return;
    reorder.mutate(next, { onError: () => setOrder(serverOrder) });
  };

  const move = (from: number, to: number): void => {
    const next = moveItem(order, from, to);
    const moved = byId.get(next[to] ?? '');
    setOrder(next);
    save(next);
    if (moved) {
      setAnnouncement(
        fill(copy.moved, { name: sectionHeadline(moved, campaigns) || copy.untitled, position: to + 1, total: next.length }),
      );
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <Reorder.Group
        as="ol"
        axis="y"
        values={order}
        onReorder={(next: string[]) => {
          dragOrder.current = next;
          setOrder(next);
        }}
        className="flex flex-col gap-2"
      >
        <AnimatePresence initial={false}>
          {order.map((id, index) => {
            const section = byId.get(id);
            if (!section) return null;
            return (
              <SectionRow
                key={id}
                section={section}
                index={index}
                total={order.length}
                now={now}
                canWrite={canWrite}
                busy={busy}
                onMove={move}
                onDragStart={() => {
                  dragOrder.current = order;
                }}
                onDragEnd={() => save(dragOrder.current)}
                onToggle={(isActive) => update.mutate({ id, input: { isActive } })}
                onEdit={() => onEdit(section)}
                onDelete={() => onDelete(section)}
              />
            );
          })}
        </AnimatePresence>
      </Reorder.Group>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </MotionConfig>
  );
};

type SectionsScreenProps = {
  /** The built-in homepage as sections, computed on the server from every dictionary. */
  defaults: CreateSectionInput[];
};

/** The homepage sections, top to bottom, with add, edit, reorder, show/hide and delete. */
export const SectionsScreen = ({ defaults }: SectionsScreenProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.content;
  const canWrite = usePermission('content.write');
  const sections = useSections();
  const remove = useDeleteSection();
  const importDefaults = useImportSections();
  const categoryOptions = useCategoryOptions();
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [deleting, setDeleting] = useState<AdminSection | null>(null);
  const [editing, setEditing] = useState<SheetTarget | null>(null);

  const list = sections.data ?? [];
  const presentKinds = list.map((section) => section.kind);
  const pick = (kind: SectionKind): void => {
    setGalleryOpen(false);
    setEditing({ mode: 'create', kind });
  };

  const addButton = canWrite ? (
    <Button onClick={() => setGalleryOpen(true)}>
      <PlusIcon data-icon="inline-start" aria-hidden />
      {copy.home.addSection}
    </Button>
  ) : null;

  return (
    <>
      <AdminPageHeader title={copy.title} lead={copy.home.lead} actions={list.length > 0 ? addButton : null} />
      <ContentNav />
      {canWrite ? null : <p className="mb-4 text-sm text-muted-foreground">{copy.readOnly}</p>}
      {sections.isPending ? (
        <div className="flex flex-col gap-2">
          {SKELETON_KEYS.map((key) => (
            <Skeleton key={key} className="h-20 w-full rounded-xl" />
          ))}
        </div>
      ) : null}
      {sections.error ? <QueryError error={sections.error} onRetry={() => void sections.refetch()} /> : null}
      {sections.data && list.length === 0 ? (
        <Empty className="rounded-xl border border-dashed bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <LayoutTemplateIcon aria-hidden />
            </EmptyMedia>
            <EmptyTitle>{copy.home.empty.title}</EmptyTitle>
            <EmptyDescription>{copy.home.empty.body}</EmptyDescription>
          </EmptyHeader>
          {canWrite ? (
            <EmptyContent className="flex-row flex-wrap justify-center">
              <Button onClick={() => importDefaults.mutate(withCatalogTiles(defaults, categoryOptions.data ?? []))}
                disabled={importDefaults.isPending || categoryOptions.isPending}
              >
                {importDefaults.isPending ? <Spinner data-icon="inline-start" /> : null}
                {copy.home.empty.importAction}
              </Button>
              <Button variant="outline" onClick={() => setGalleryOpen(true)}>
                <PlusIcon data-icon="inline-start" aria-hidden />
                {copy.home.addSection}
              </Button>
            </EmptyContent>
          ) : null}
        </Empty>
      ) : null}
      {list.length > 0 ? (
        <SectionList
          sections={list}
          canWrite={canWrite}
          onEdit={(section) => setEditing({ mode: 'edit', section })}
          onDelete={setDeleting}
        />
      ) : null}

      <KindGallery
        open={galleryOpen}
        onOpenChange={setGalleryOpen}
        presentKinds={presentKinds}
        onPick={pick}
      />
      <SectionSheet target={editing} onClose={() => setEditing(null)} canWrite={canWrite} />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={copy.home.deleteTitle}
        description={copy.home.deleteBody}
        confirmLabel={copy.home.delete}
        destructive
        isPending={remove.isPending}
        onConfirm={() => {
          if (deleting) remove.mutate(deleting.id, { onSuccess: () => setDeleting(null) });
        }}
      />
    </>
  );
};
