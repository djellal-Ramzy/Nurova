'use client';

import { createColumnHelper, createSortedRowModel, rowSortingFeature, sortFn_basic, sortFn_text, tableFeatures, useTable } from '@tanstack/react-table';
import { ArrowDownIcon, ArrowUpIcon, ChevronsUpDownIcon } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatMoney, formatRate, formatStoreDay, NO_VALUE } from '@/features/analytics/format';
import { LOCALE_DEFINITIONS, type Locale } from '@/i18n/config';
import { formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { cn } from '@/lib/utils';
import type { ColumnFormat, ColumnSpec, TabRow } from '../model';

const features = tableFeatures({ rowSortingFeature, sortedRowModel: createSortedRowModel(), sortFns: { basic: sortFn_basic, text: sortFn_text } });
const helper = createColumnHelper<typeof features, TabRow>();
const SKELETON_ROWS = 6;
const SKELETON_KEYS = Array.from({ length: SKELETON_ROWS }, (_, index) => `skeleton-${index}`);
const DECIMAL_DIGITS = 1;

type CellValue = string | number | null;

const FORMATTERS: Readonly<Record<ColumnFormat, (locale: Locale, value: CellValue) => string>> = {
  day: (locale, value) => formatStoreDay(locale, String(value)),
  count: (locale, value) => formatNumber(locale, Number(value)),
  money: (locale, value) => formatMoney(locale, String(value)),
  rate: (locale, value) => formatRate(locale, value as number),
  decimal: (locale, value) => new Intl.NumberFormat(LOCALE_DEFINITIONS[locale].intl, { maximumFractionDigits: DECIMAL_DIGITS }).format(Number(value)),
  text: (_locale, value) => String(value),
};

const display = (locale: Locale, format: ColumnFormat, value: CellValue): string => (value === null ? NO_VALUE : FORMATTERS[format](locale, value));

type ReportTableProps = {
  columns: readonly ColumnSpec<TabRow>[];
  rows: readonly TabRow[];
  isLoading: boolean;
  /** Shown in place of a missing text value (the staff member of system calls, for example). */
  missingText: string;
  /** Display names for raw text values ("direct" → "Direct (no campaign)"). */
  textLabels?: Readonly<Record<string, string>>;
};

/** A sortable table: click a header to sort, again to reverse. Numbers align to the end. */
export const ReportTable = ({ columns, rows, isLoading, missingText, textLabels = {} }: ReportTableProps): ReactNode => {
  const { locale, t } = useI18n();
  const headers = t.admin.reports.columns;

  const tableColumns = useMemo(
    () =>
      helper.columns(
        columns.map((spec) =>
          helper.accessor((row) => spec.value(row), {
            id: spec.id,
            header: headers[spec.id],
            sortFn: spec.format === 'text' ? 'text' : 'basic',
            sortUndefined: 'last',
            cell: ({ row }) => {
              const value = spec.value(row.original);
              const detail = spec.detail?.(row.original);
              if (spec.format !== 'text') return <span className="tabular-nums">{display(locale, spec.format, value)}</span>;
              return (
                <span className="flex min-w-0 flex-col">
                  <span className={cn('truncate', value === null ? 'text-muted-foreground' : 'font-medium')}>{value === null ? missingText : (textLabels[String(value)] ?? value)}</span>
                  {detail ? <span className="truncate text-xs text-muted-foreground">{detail}</span> : null}
                </span>
              );
            },
          }),
        ),
      ),
    [columns, headers, locale, missingText, textLabels],
  );

  // useTable needs a mutable array; the table never mutates it.
  const data = useMemo(() => [...rows], [rows]);
  const table = useTable({ features, columns: tableColumns, data });
  const alignOf = (id: string): string => (columns.find((spec) => spec.id === id)?.format === 'text' ? 'text-start' : 'text-end');

  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <Table>
        <TableHeader className="bg-muted/50">
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id} className="hover:bg-transparent">
              {group.headers.map((header) => {
                const sorted = header.column.getIsSorted();
                const SortIcon = { asc: ArrowUpIcon, desc: ArrowDownIcon, none: ChevronsUpDownIcon }[sorted || 'none'];
                return (
                  <TableHead key={header.id} aria-sort={{ asc: 'ascending', desc: 'descending', none: undefined }[sorted || 'none'] as 'ascending' | 'descending' | undefined} className={cn('h-10 text-xs font-medium text-muted-foreground', alignOf(header.column.id))}>
                    <button
                      type="button"
                      onClick={header.column.getToggleSortingHandler()}
                      className={cn('inline-flex items-center gap-1 rounded-sm hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring', alignOf(header.column.id) === 'text-end' && 'flex-row-reverse')}
                    >
                      <table.FlexRender header={header} />
                      <SortIcon aria-hidden className={cn('size-3.5', !sorted && 'opacity-40')} />
                    </button>
                  </TableHead>
                );
              })}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {isLoading
            ? SKELETON_KEYS.map((key) => (
                <TableRow key={key}>
                  <TableCell colSpan={columns.length}>
                    <Skeleton className="h-8 w-full" />
                  </TableCell>
                </TableRow>
              ))
            : table.getRowModel().rows.map((row) => (
                <TableRow key={row.id}>
                  {row.getAllCells().map((cell) => (
                    <TableCell key={cell.id} className={cn('max-w-64 py-2.5', alignOf(cell.column.id))}>
                      <table.FlexRender cell={cell} />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
        </TableBody>
      </Table>
    </div>
  );
};
