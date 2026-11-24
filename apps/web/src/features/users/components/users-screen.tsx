'use client';

import type { UserResponse } from '@nuvora/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeftIcon, ChevronRightIcon, SearchIcon, UserPlusIcon, UsersIcon, XIcon } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ConfirmDialog } from '@/components/feedback/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { QueryError } from '@/features/admin/components/query-error';
import { roleLabel } from '@/features/admin/labels';
import { hasPermission, useCurrentUser } from '@/features/auth/use-session';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { fill, formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { DEFAULT_USERS_PAGE_SIZE, usersApi, usersKeys, type ListUsersQuery } from '../api';
import { useUserActions } from '../use-user-mutations';
import { ChangeRoleDialog } from './change-role-dialog';
import { ResetPasswordDialog } from './reset-password-dialog';
import { useRoles } from './role-select';
import { UserDetailSheet } from './user-detail-sheet';
import { UserFormDialog } from './user-form-dialog';
import type { UserAction } from './user-row-actions';
import { UsersTable } from './users-table';

const SEARCH_DEBOUNCE_MS = 300;
const ALL = 'all';
const STATUS_VALUES = { active: true, inactive: false } as const;
type StatusFilter = keyof typeof STATUS_VALUES | typeof ALL;

type ConfirmAction = 'deactivate' | 'revokeSessions' | 'delete';
type Overlay =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit' | 'changeRole' | 'resetPassword' | 'view'; user: UserResponse }
  | { kind: 'confirm'; action: ConfirmAction; user: UserResponse };

const CONFIRM_ACTIONS: readonly UserAction[] = ['deactivate', 'revokeSessions', 'delete'];
const isConfirmAction = (action: UserAction): action is ConfirmAction => CONFIRM_ACTIONS.includes(action);

/** Which mutation of useUserActions each confirmed action runs. */
const MUTATION_FOR = {
  deactivate: 'deactivate',
  revokeSessions: 'revokeSessions',
  delete: 'remove',
} as const satisfies Record<ConfirmAction, keyof ReturnType<typeof useUserActions>>;

const parsePage = (raw: string | null): number => {
  const page = Number(raw);
  return Number.isInteger(page) && page > 0 ? page : 1;
};

const parseStatus = (raw: string | null): StatusFilter => (raw === 'active' || raw === 'inactive' ? raw : ALL);

/** Filters live in the URL so a filtered list can be bookmarked, shared and survives a reload. */
const useUsersQueryState = () => {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const setParams = useCallback(
    (changes: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams);
      Object.entries(changes).forEach(([key, value]) => (value ? next.set(key, value) : next.delete(key)));
      const query = next.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [searchParams, router, pathname],
  );

  return {
    page: parsePage(searchParams.get('page')),
    search: searchParams.get('q') ?? '',
    roleId: searchParams.get('role') ?? '',
    status: parseStatus(searchParams.get('status')),
    wantsCreate: searchParams.get('create') === '1',
    setParams,
  };
};

export const UsersScreen = (): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.users;
  const actor = useCurrentUser();
  const canCreate = hasPermission(actor, 'users.write');
  const canFilterByRole = hasPermission(actor, 'roles.read');
  const state = useUsersQueryState();
  const { setParams } = state;
  const [searchInput, setSearchInput] = useState(state.search);
  const debouncedSearch = useDebouncedValue(searchInput.trim(), SEARCH_DEBOUNCE_MS);
  // "?create=1" (the overview shortcut) opens the form on arrival.
  const [overlay, setOverlay] = useState<Overlay>(() =>
    state.wantsCreate && canCreate ? { kind: 'create' } : { kind: 'none' },
  );
  const actions = useUserActions();
  const roles = useRoles();

  useEffect(() => {
    if (debouncedSearch !== state.search) setParams({ q: debouncedSearch || null, page: null });
  }, [debouncedSearch, state.search, setParams]);

  // The shortcut flag is consumed once, so a reload does not reopen the form.
  useEffect(() => {
    if (state.wantsCreate) setParams({ create: null });
  }, [state.wantsCreate, setParams]);

  const query: ListUsersQuery = {
    page: state.page,
    pageSize: DEFAULT_USERS_PAGE_SIZE,
    ...(state.search ? { search: state.search } : {}),
    ...(state.roleId ? { roleId: state.roleId } : {}),
    ...(state.status === ALL ? {} : { isActive: STATUS_VALUES[state.status] }),
  };

  const users = useQuery({
    queryKey: usersKeys.list(query),
    queryFn: ({ signal }) => usersApi.list(query, signal),
    placeholderData: keepPreviousData,
  });

  const activate = actions.activate.mutate;
  const handleAction = useCallback(
    (action: UserAction, user: UserResponse) => {
      // Activation is harmless and reversible, so it runs at once without a confirmation step.
      if (action === 'activate') activate(user);
      else if (isConfirmAction(action)) setOverlay({ kind: 'confirm', action, user });
      else setOverlay({ kind: action, user });
    },
    [activate],
  );

  const closeOverlay = (): void => setOverlay({ kind: 'none' });
  const closeOnDismiss = (open: boolean): void => {
    if (!open) closeOverlay();
  };
  const hasFilters = Boolean(state.search || state.roleId || state.status !== ALL);
  const meta = users.data?.meta;
  const roleItems = [
    { value: ALL, label: copy.allRoles },
    ...(roles.data ?? []).map((role) => ({ value: role.id, label: roleLabel(role, t) })),
  ];
  const statusItems = [
    { value: ALL, label: copy.allStatuses },
    { value: 'active', label: copy.active },
    { value: 'inactive', label: copy.inactive },
  ];

  const confirmCopy = {
    deactivate: { title: copy.confirm.deactivateTitle, body: copy.confirm.deactivateBody, action: copy.confirm.deactivateAction },
    revokeSessions: { title: copy.confirm.revokeTitle, body: copy.confirm.revokeBody, action: copy.confirm.revokeAction },
    delete: { title: copy.confirm.deleteTitle, body: copy.confirm.deleteBody, action: copy.confirm.deleteAction },
  } satisfies Record<ConfirmAction, { title: string; body: string; action: string }>;

  const runConfirmed = async (action: ConfirmAction, user: UserResponse): Promise<void> => {
    try {
      await actions[MUTATION_FOR[action]].mutateAsync(user);
      closeOverlay();
    } catch {
      // The mutation's error toast explains the refusal; the dialog stays open to retry or cancel.
    }
  };

  const clearFilters = (): void => {
    setSearchInput('');
    setParams({ q: null, role: null, status: null, page: null });
  };

  const confirming = overlay.kind === 'confirm' ? overlay : null;

  const renderResults = (): ReactNode => {
    if (users.isError) return <QueryError error={users.error} onRetry={() => void users.refetch()} />;
    if (users.data && !users.data.items.length) {
      return (
        <Empty className="border bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <UsersIcon />
            </EmptyMedia>
            <EmptyTitle>{copy.emptyTitle}</EmptyTitle>
            <EmptyDescription>{copy.emptyBody}</EmptyDescription>
          </EmptyHeader>
          {hasFilters ? (
            <EmptyContent>
              <Button variant="outline" onClick={clearFilters}>
                {copy.clearFilters}
              </Button>
            </EmptyContent>
          ) : null}
        </Empty>
      );
    }
    return <UsersTable users={users.data?.items ?? []} isLoading={users.isPending} onAction={handleAction} />;
  };

  return (
    <>
      <AdminPageHeader
        title={copy.title}
        lead={copy.lead}
        actions={
          canCreate ? (
            <Button onClick={() => setOverlay({ kind: 'create' })}>
              <UserPlusIcon data-icon="inline-start" />
              {copy.create}
            </Button>
          ) : null
        }
      />

      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center">
        <InputGroup className="md:max-w-xs">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder={copy.searchPlaceholder}
            aria-label={copy.searchLabel}
          />
        </InputGroup>
        <div className="flex flex-wrap gap-2">
          {canFilterByRole ? (
            <Select
              items={roleItems}
              value={state.roleId || ALL}
              onValueChange={(value) => setParams({ role: value && value !== ALL ? value : null, page: null })}
            >
              <SelectTrigger className="min-w-40" aria-label={copy.filterRole}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {roleItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          ) : null}
          <Select
            items={statusItems}
            value={state.status}
            onValueChange={(value) => setParams({ status: value && value !== ALL ? value : null, page: null })}
          >
            <SelectTrigger className="min-w-36" aria-label={copy.filterStatus}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {statusItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          {hasFilters ? (
            <Button variant="ghost" onClick={clearFilters}>
              <XIcon data-icon="inline-start" />
              {copy.clearFilters}
            </Button>
          ) : null}
        </div>
        {meta ? (
          <p className="tabular text-sm text-muted-foreground md:ms-auto" aria-live="polite">
            {fill(copy.total, { count: formatNumber(locale, meta.totalItems) })}
          </p>
        ) : null}
      </div>

      {renderResults()}

      {meta && meta.totalPages > 1 ? (
        <nav className="mt-4 flex items-center justify-between gap-4" aria-label={copy.title}>
          <p className="tabular text-sm text-muted-foreground">
            {fill(t.common.pageOf, { page: formatNumber(locale, meta.page), total: formatNumber(locale, meta.totalPages) })}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={meta.page <= 1 || users.isFetching}
              onClick={() => setParams({ page: meta.page - 1 > 1 ? String(meta.page - 1) : null })}
            >
              <ChevronLeftIcon data-icon="inline-start" className="rtl:rotate-180" />
              {t.common.previous}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={meta.page >= meta.totalPages || users.isFetching}
              onClick={() => setParams({ page: String(meta.page + 1) })}
            >
              {t.common.next}
              <ChevronRightIcon data-icon="inline-end" className="rtl:rotate-180" />
            </Button>
          </div>
        </nav>
      ) : null}

      <UserFormDialog
        open={overlay.kind === 'create' || overlay.kind === 'edit'}
        onOpenChange={closeOnDismiss}
        user={overlay.kind === 'edit' ? overlay.user : undefined}
      />
      <ChangeRoleDialog user={overlay.kind === 'changeRole' ? overlay.user : null} onOpenChange={closeOnDismiss} />
      <ResetPasswordDialog user={overlay.kind === 'resetPassword' ? overlay.user : null} onOpenChange={closeOnDismiss} />
      <UserDetailSheet user={overlay.kind === 'view' ? overlay.user : null} onOpenChange={closeOnDismiss} />
      {confirming ? (
        <ConfirmDialog
          open
          onOpenChange={closeOnDismiss}
          title={fill(confirmCopy[confirming.action].title, { name: confirming.user.fullName })}
          description={confirmCopy[confirming.action].body}
          confirmLabel={confirmCopy[confirming.action].action}
          destructive={confirming.action !== 'revokeSessions'}
          isPending={actions[MUTATION_FOR[confirming.action]].isPending}
          onConfirm={() => void runConfirmed(confirming.action, confirming.user)}
        />
      ) : null}
    </>
  );
};
