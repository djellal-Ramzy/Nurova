'use client';

import type { RoleResponse } from '@nuvora/contracts';
import { useQuery } from '@tanstack/react-query';
import { useMemo, type ReactNode } from 'react';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { roleLabel } from '@/features/admin/labels';
import { useCurrentUser } from '@/features/auth/use-session';
import { rolesApi, rolesKeys } from '@/features/roles/api';
import { useI18n } from '@/i18n/i18n-provider';
import { assignableRoles } from '../access';

type RoleSelectProps = {
  id: string;
  value: string;
  onChange: (roleId: string) => void;
  invalid?: boolean;
  /** Hides this role from the options (the user's current role when changing it). */
  excludeRoleId?: string;
};

export const useRoles = () => useQuery({ queryKey: rolesKeys.all, queryFn: rolesApi.list });

export const RoleSelect = ({ id, value, onChange, invalid, excludeRoleId }: RoleSelectProps): ReactNode => {
  const { t } = useI18n();
  const actor = useCurrentUser();
  const roles = useRoles();

  const items = useMemo(
    () =>
      assignableRoles(roles.data ?? [], actor)
        .filter((role: RoleResponse) => role.id !== excludeRoleId)
        .map((role) => ({ value: role.id, label: roleLabel(role, t) })),
    [roles.data, actor, excludeRoleId, t],
  );

  if (roles.isPending) return <Skeleton className="h-10 w-full" />;

  return (
    <Select items={items} value={value || null} onValueChange={(next) => onChange(next ?? '')}>
      <SelectTrigger id={id} className="h-10 w-full" aria-invalid={invalid}>
        <SelectValue placeholder={t.admin.users.form.rolePlaceholder} />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
};
