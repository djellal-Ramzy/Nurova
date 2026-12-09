'use client';

import type { AdminSection } from '@nuvora/contracts';
import type { SectionKind } from '@nuvora/validation';
import { ArrowDownIcon, ArrowUpIcon, GripVerticalIcon, PencilIcon, Trash2Icon } from 'lucide-react';
import { Reorder, useDragControls } from 'motion/react';
import type { ReactNode } from 'react';
import { StatusBadge, type StatusTone } from '@/components/feedback/status-badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { fill, formatDateTime } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { useCampaignOptions } from '../query';
import { sectionHeadline, sectionStatus, type SectionStatus } from './section-status';

const STATUS_TONES: Readonly<Record<SectionStatus, StatusTone>> = {
  live: 'success',
  hidden: 'neutral',
  scheduled: 'primary',
  ended: 'neutral',
};

/** Rows lift while dragged so it is clear which one moves. */
const DRAG_SHADOW = '0 12px 28px -8px rgb(13 27 41 / 0.25)';

/** Rows fade in and out where they stand; the list closes the gap with a layout animation. */
const ENTER_OFFSET = 8;
const ENTER = { opacity: 0, y: ENTER_OFFSET };
const SETTLED = { opacity: 1, y: 0 };
/** Exits are quicker than entries so the list never waits on a leaving row. */
const EXIT_SECONDS = 0.15;
const EXIT = { opacity: 0, transition: { duration: EXIT_SECONDS } };

type SectionRowProps = {
  section: AdminSection;
  index: number;
  total: number;
  now: Date;
  canWrite: boolean;
  busy: boolean;
  onMove: (from: number, to: number) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onToggle: (isActive: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
};

/** The schedule as a short line, or nothing when the section has no bounds. */
const useScheduleLine = (section: AdminSection): string | null => {
  const { locale, t } = useI18n();
  const copy = t.admin.content.home;
  const parts = [
    section.startsAt ? fill(copy.scheduled, { date: formatDateTime(locale, section.startsAt) }) : null,
    section.endsAt ? fill(copy.until, { date: formatDateTime(locale, section.endsAt) }) : null,
  ].filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join(' · ') : null;
};

/**
 * One homepage section. It moves by its handle (pointer) or by the up/down
 * buttons (keyboard and single tap); the rest of the row stays clickable.
 */
export const SectionRow = ({
  section,
  index,
  total,
  now,
  canWrite,
  busy,
  onMove,
  onDragStart,
  onDragEnd,
  onToggle,
  onEdit,
  onDelete,
}: SectionRowProps): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.content;
  const controls = useDragControls();
  const status = sectionStatus(section, now);
  const kind: SectionKind = section.kind;
  const { data: campaigns = [] } = useCampaignOptions();
  const headline = sectionHeadline(section, campaigns) || copy.home.untitled;
  const schedule = useScheduleLine(section);

  return (
    <Reorder.Item
      as="li"
      value={section.id}
      dragListener={false}
      dragControls={controls}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      initial={ENTER}
      animate={SETTLED}
      exit={EXIT}
      whileDrag={{ boxShadow: DRAG_SHADOW, zIndex: 1 }}
      className="relative flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-card p-3 sm:flex-nowrap sm:p-4"
    >
      {canWrite ? (
        <button
          type="button"
          aria-label={copy.home.dragHandle}
          title={copy.home.dragHandle}
          tabIndex={-1}
          onPointerDown={(event) => controls.start(event)}
          className="hidden size-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:bg-muted active:cursor-grabbing sm:flex"
        >
          <GripVerticalIcon aria-hidden className="size-5" />
        </button>
      ) : null}
      <span
        aria-hidden
        className="tabular flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-sunken text-sm font-semibold text-muted-foreground"
      >
        {index + 1}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{copy.kinds[kind].name}</span>
          <StatusBadge tone={STATUS_TONES[status]}>{copy.home.statuses[status]}</StatusBadge>
        </span>
        <span dir="rtl" lang="ar" className="truncate font-medium">
          {headline}
        </span>
        {schedule ? <span className="text-xs text-muted-foreground">{schedule}</span> : null}
      </div>
      <div className="ms-auto flex shrink-0 items-center gap-1">
        <span className="flex min-h-11 items-center px-2">
          <Switch
            aria-label={`${copy.home.show}: ${headline}`}
            checked={section.isActive}
            disabled={!canWrite || busy}
            onCheckedChange={(checked) => onToggle(checked)}
          />
        </span>
        {canWrite ? (
          <>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`${copy.home.moveUp}: ${headline}`}
              title={copy.home.moveUp}
              disabled={busy || index === 0}
              onClick={() => onMove(index, index - 1)}
            >
              <ArrowUpIcon aria-hidden />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`${copy.home.moveDown}: ${headline}`}
              title={copy.home.moveDown}
              disabled={busy || index === total - 1}
              onClick={() => onMove(index, index + 1)}
            >
              <ArrowDownIcon aria-hidden />
            </Button>
            <Button variant="ghost" size="icon" aria-label={`${copy.home.edit}: ${headline}`} title={copy.home.edit} onClick={onEdit}>
              <PencilIcon aria-hidden />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`${copy.home.delete}: ${headline}`}
              title={copy.home.delete}
              disabled={busy}
              onClick={onDelete}
              className="text-destructive hover:text-destructive"
            >
              <Trash2Icon aria-hidden />
            </Button>
          </>
        ) : null}
      </div>
    </Reorder.Item>
  );
};
