'use client';

import {
  OWNER_ROLE_KEY,
  isPermissionKey,
  type PermissionKey,
  type PermissionResponse,
  type RoleResponse,
} from '@nuvora/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { InfoIcon, LockIcon, ShieldCheckIcon } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { QueryError } from '@/features/admin/components/query-error';
import { roleLabel } from '@/features/admin/labels';
import { hasPermission, useCurrentUser } from '@/features/auth/use-session';
import { reloadCurrentUser } from '@/features/auth/session/session-store';
import type { Dictionary } from '@/i18n/dictionaries';
import { fill, formatNumber } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';
import { rolesApi, rolesKeys } from '../api';
import { changeCount, diffPermissions } from '../permission-diff';

type PermissionGroupView = { group: string; permissions: PermissionResponse[] };

const ROLE_SKELETONS = ['first', 'second', 'third'] as const;

/** Groups the API's catalog, keeping the order the API returns. */
const groupCatalog = (catalog: readonly PermissionResponse[]): PermissionGroupView[] =>
  [...new Set(catalog.map((permission) => permission.group))].map((group) => ({
    group,
    permissions: catalog.filter((permission) => permission.group === group),
  }));

type GroupLabels = Dictionary['admin']['roles']['permissionGroups'];
const isKnownGroup = (group: string, labels: GroupLabels): group is keyof GroupLabels => group in labels;

/** Known groups are translated; a group added server-side later still shows its raw name. */
const groupLabel = (group: string, t: Dictionary): string =>
  isKnownGroup(group, t.admin.roles.permissionGroups) ? t.admin.roles.permissionGroups[group] : group;

const permissionLabel = (permission: PermissionResponse, t: Dictionary): string =>
  isPermissionKey(permission.key) ? t.admin.roles.permissions[permission.key] : permission.description;

type ReadOnlyReason = 'protected' | 'own' | 'noPermission' | 'notDominated' | null;

/** Mirrors the API's edit rules for role permissions (docs/architecture/AUTH.md, "Privilege rules"). */
const readOnlyReason = (role: RoleResponse, actor: ReturnType<typeof useCurrentUser>): ReadOnlyReason => {
  if (role.isProtected || role.key === OWNER_ROLE_KEY) return 'protected';
  if (role.id === actor.role.id) return 'own';
  if (!hasPermission(actor, 'roles.manage')) return 'noPermission';
  const dominated = role.permissions.every((key) => actor.permissions.includes(key));
  return dominated || actor.role.key === OWNER_ROLE_KEY ? null : 'notDominated';
};

export const RolesScreen = (): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.roles;
  const roles = useQuery({ queryKey: rolesKeys.all, queryFn: rolesApi.list });
  const catalog = useQuery({ queryKey: rolesKeys.permissions, queryFn: rolesApi.permissions });
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const selected = roles.data?.find((role) => role.id === selectedId) ?? roles.data?.[0] ?? null;

  const renderEditor = (): ReactNode => {
    if (selected && catalog.data) {
      // Keyed on updatedAt so a saved change resets the draft to the server's version.
      return <RolePermissionsEditor key={`${selected.id}:${selected.updatedAt}`} role={selected} catalog={catalog.data} />;
    }
    if (roles.data && !roles.data.length) {
      return (
        <Empty className="border bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ShieldCheckIcon />
            </EmptyMedia>
            <EmptyTitle>{copy.emptyTitle}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      );
    }
    return <Skeleton className="h-128 w-full rounded-xl" />;
  };

  if (roles.isError || catalog.isError) {
    return (
      <>
        <AdminPageHeader title={copy.title} lead={copy.lead} />
        <QueryError
          error={roles.error ?? catalog.error}
          onRetry={() => {
            void roles.refetch();
            void catalog.refetch();
          }}
        />
      </>
    );
  }

  return (
    <>
      <AdminPageHeader title={copy.title} lead={copy.lead} />
      <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
        <nav aria-label={copy.selectRole}>
          <ul className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
            {roles.isPending
              ? ROLE_SKELETONS.map((key) => <Skeleton key={key} className="h-16 min-w-48 lg:min-w-0" />)
              : roles.data.map((role) => (
                  <li key={role.id} className="min-w-48 lg:min-w-0">
                    <button
                      type="button"
                      onClick={() => setSelectedId(role.id)}
                      aria-current={role.id === selected?.id ? 'true' : undefined}
                      className={cn(
                        'flex w-full flex-col items-start gap-1 rounded-lg border bg-card px-4 py-3 text-start transition-colors hover:bg-muted/60',
                        'aria-current:border-primary aria-current:ring-1 aria-current:ring-primary',
                      )}
                    >
                      <span className="flex w-full items-center gap-2">
                        <span className="truncate font-medium">{roleLabel(role, t)}</span>
                        {role.isProtected ? <LockIcon aria-hidden className="size-3.5 text-muted-foreground" /> : null}
                      </span>
                      <span className="tabular text-xs text-muted-foreground">
                        {fill(copy.members, { count: formatNumber(locale, role.userCount) })}
                      </span>
                    </button>
                  </li>
                ))}
          </ul>
        </nav>

        {renderEditor()}
      </div>
    </>
  );
};

type EditorProps = { role: RoleResponse; catalog: readonly PermissionResponse[] };

const RolePermissionsEditor = ({ role, catalog }: EditorProps): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.roles;
  const actor = useCurrentUser();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<ReadonlySet<PermissionKey>>(() => new Set(role.permissions));
  const groups = useMemo(() => groupCatalog(catalog), [catalog]);
  const reason = readOnlyReason(role, actor);
  const editable = reason === null;
  const change = diffPermissions(role.permissions, draft);
  const pending = changeCount(change);

  const save = useMutation({
    mutationFn: () => rolesApi.updatePermissions(role.id, change),
    onSuccess: async () => {
      toast.success(copy.saved);
      await queryClient.invalidateQueries({ queryKey: rolesKeys.all });
      // The editor's own permissions are unaffected (own role is read-only), but keep the session fresh.
      await reloadCurrentUser();
    },
    onError: (error) => toast.error(errorMessage(error, t.errors)),
  });

  const toggle = (key: PermissionKey, checked: boolean): void => {
    setDraft((current) => {
      const next = new Set(current);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const notes: Record<Exclude<ReadOnlyReason, null>, string> = {
    protected: copy.protectedNote,
    own: copy.ownRoleNote,
    noPermission: copy.readOnlyNote,
    notDominated: copy.readOnlyNote,
  };

  return (
    <Card>
      <CardHeader className="border-b">
        <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
          {roleLabel(role, t)}
          {role.isSystem ? <Badge variant="secondary">{copy.systemRole}</Badge> : null}
        </CardTitle>
        <CardDescription className="tabular">
          {fill(copy.granted, { count: formatNumber(locale, draft.size), total: formatNumber(locale, catalog.length) })}
          {' · '}
          {fill(copy.members, { count: formatNumber(locale, role.userCount) })}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {reason ? (
          <Alert>
            <InfoIcon aria-hidden />
            <AlertDescription>{notes[reason]}</AlertDescription>
          </Alert>
        ) : null}

        <div className="grid gap-6 xl:grid-cols-2">
          {groups.map(({ group, permissions }) => {
            const grantedInGroup = permissions.filter((permission) => isPermissionKey(permission.key) && draft.has(permission.key)).length;
            return (
              <fieldset key={group} className="rounded-lg border">
                <legend className="sr-only">{groupLabel(group, t)}</legend>
                <div aria-hidden className="flex items-center justify-between border-b bg-muted/40 px-4 py-2.5">
                  <span className="text-sm font-semibold">{groupLabel(group, t)}</span>
                  <span className="tabular text-xs text-muted-foreground">
                    {fill(copy.groupGranted, { count: formatNumber(locale, grantedInGroup), total: formatNumber(locale, permissions.length) })}
                  </span>
                </div>
                <ul className="divide-y">
                  {permissions.map((permission) => {
                    const key = permission.key;
                    const checked = draft.has(key);
                    // Granting is limited to permissions the editor holds; revoking is not.
                    const cannotGrant = !checked && !actor.permissions.includes(key) && actor.role.key !== OWNER_ROLE_KEY;
                    const id = `perm-${role.id}-${key}`;
                    return (
                      <li key={key} className="flex items-start gap-3 px-4 py-3">
                        <Checkbox
                          id={id}
                          checked={checked}
                          disabled={!editable || cannotGrant || save.isPending}
                          onCheckedChange={(next) => toggle(key, next)}
                          className="mt-0.5"
                        />
                        <label htmlFor={id} className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
                          <span className={cn(cannotGrant && editable && 'text-muted-foreground')}>{permissionLabel(permission, t)}</span>
                          <code dir="ltr" className="text-start text-xs text-muted-foreground">
                            {key}
                          </code>
                          {cannotGrant && editable ? <span className="text-xs text-muted-foreground">{copy.cannotGrant}</span> : null}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
            );
          })}
        </div>
      </CardContent>

      {editable && pending ? (
        <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t bg-card/95 px-4 py-3 backdrop-blur">
          <span className="tabular text-sm font-medium" aria-live="polite">
            {fill(copy.pendingChanges, { count: formatNumber(locale, pending) })}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" disabled={save.isPending} onClick={() => setDraft(new Set(role.permissions))}>
              {copy.discard}
            </Button>
            <Button disabled={save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? <Spinner data-icon="inline-start" /> : null}
              {copy.save}
            </Button>
          </div>
        </div>
      ) : null}
    </Card>
  );
};
