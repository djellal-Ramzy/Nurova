'use client';

import type { UserResponse } from '@nuvora/contracts';
import { createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table';
import { useMemo, type ReactNode } from 'react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { initials, roleLabel } from '@/features/admin/labels';
import { useCurrentUser } from '@/features/auth/use-session';
import { formatDate, formatDateTime } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { cn } from '@/lib/utils';
import { UserRowActions, type UserAction } from './user-row-actions';
import { UserStatusBadge } from './user-status-badge';

/**
 * Core features only: pagination and filtering are done by the API
 * (GET /users ?page&pageSize&search&roleId&isActive). The API has no sort
 * parameter, so no column pretends to be sortable.
 */
const features = tableFeatures({});
const helper = createColumnHelper<typeof features, UserResponse>();

const SKELETON_ROWS = 6;
const SKELETON_KEYS = Array.from({ length: SKELETON_ROWS }, (_, index) => `skeleton-${index}`);

type UsersTableProps = {
  users: readonly UserResponse[];
  isLoading: boolean;
  onAction: (action: UserAction, user: UserResponse) => void;
};

export const UsersTable = ({ users, isLoading, onAction }: UsersTableProps): ReactNode => {
  const { locale, t } = useI18n();
  const actor = useCurrentUser();
  const copy = t.admin.users;

  const columns = useMemo(
    () =>
      helper.columns([
        helper.accessor('fullName', {
          header: copy.columns.user,
          cell: ({ row }) => {
            const user = row.original;
            return (
              <button
                type="button"
                onClick={() => onAction('view', user)}
                className="flex min-w-0 items-center gap-3 rounded-md text-start"
              >
                <Avatar className="size-8">
                  <AvatarFallback className="bg-secondary text-xs font-semibold text-primary">{initials(user.fullName)}</AvatarFallback>
                </Avatar>
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="truncate font-medium hover:underline">{user.fullName}</span>
                    {user.id === actor.id ? <Badge variant="secondary">{copy.you}</Badge> : null}
                  </span>
                  <span dir="ltr" className="block truncate text-start text-xs text-muted-foreground">
                    {user.email}
                  </span>
                </span>
              </button>
            );
          },
        }),
        helper.accessor((user) => user.role.key, {
          id: 'role',
          header: copy.columns.role,
          cell: ({ row }) => roleLabel(row.original.role, t),
        }),
        helper.accessor('isActive', {
          header: copy.columns.status,
          cell: ({ row }) => (
            <UserStatusBadge isActive={row.original.isActive} activeLabel={copy.active} inactiveLabel={copy.inactive} />
          ),
        }),
        helper.accessor('lastLoginAt', {
          header: copy.columns.lastLogin,
          cell: ({ row }) => (
            <span className="tabular text-muted-foreground">
              {row.original.lastLoginAt ? formatDateTime(locale, row.original.lastLoginAt) : t.common.never}
            </span>
          ),
        }),
        helper.accessor('createdAt', {
          header: copy.columns.created,
          cell: ({ row }) => <span className="tabular text-muted-foreground">{formatDate(locale, row.original.createdAt)}</span>,
        }),
        helper.display({
          id: 'actions',
          header: () => <span className="sr-only">{copy.columns.actions}</span>,
          cell: ({ row }) => <UserRowActions user={row.original} onAction={onAction} />,
        }),
      ]),
    [copy, t, locale, actor.id, onAction],
  );

  // useTable needs a mutable array; the prop is readonly by contract, the table never mutates it.
  const data = useMemo(() => [...users], [users]);
  const table = useTable({ features, columns, data });

  /** Secondary columns give way on narrow screens; name, status and actions always stay. */
  const hiddenOnSmall = new Set(['role', 'lastLoginAt', 'createdAt']);

  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <Table>
        <TableHeader className="bg-muted/50">
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id} className="hover:bg-transparent">
              {group.headers.map((header) => (
                <TableHead
                  key={header.id}
                  className={cn(
                    'h-10 text-xs font-medium text-muted-foreground',
                    hiddenOnSmall.has(header.column.id) && 'hidden md:table-cell',
                    header.column.id === 'actions' && 'w-12',
                  )}
                >
                  {header.isPlaceholder ? null : <table.FlexRender header={header} />}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {isLoading
            ? SKELETON_KEYS.map((key) => (
                <TableRow key={key}>
                  <TableCell colSpan={columns.length}>
                    <Skeleton className="h-9 w-full" />
                  </TableCell>
                </TableRow>
              ))
            : table.getRowModel().rows.map((row) => (
                <TableRow key={row.id} data-inactive={!row.original.isActive || undefined} className="data-inactive:opacity-70">
                  {row.getAllCells().map((cell) => (
                    <TableCell
                      key={cell.id}
                      className={cn('py-3', hiddenOnSmall.has(cell.column.id) && 'hidden md:table-cell')}
                    >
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
