'use client';

import type { UserResponse } from '@nuvora/contracts';
import type { ReactNode } from 'react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { initials, roleLabel } from '@/features/admin/labels';
import { formatDateTime } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { UserStatusBadge } from './user-status-badge';

type UserDetailSheetProps = { user: UserResponse | null; onOpenChange: (open: boolean) => void; actions?: ReactNode };

const Row = ({ label, children }: { label: string; children: ReactNode }): ReactNode => (
  <div className="grid grid-cols-[8rem_1fr] gap-3 py-2.5 text-sm">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="min-w-0 font-medium">{children}</dd>
  </div>
);

export const UserDetailSheet = ({ user, onOpenChange, actions }: UserDetailSheetProps): ReactNode => {
  const { locale, direction, t } = useI18n();
  const copy = t.admin.users.detail;

  return (
    <Sheet open={Boolean(user)} onOpenChange={onOpenChange}>
      <SheetContent side={direction === 'rtl' ? 'left' : 'right'} className="w-full gap-0 sm:max-w-md">
        {user ? (
          <>
            <SheetHeader className="border-b">
              <div className="flex items-center gap-3">
                <Avatar className="size-11">
                  <AvatarFallback className="bg-secondary font-semibold text-primary">{initials(user.fullName)}</AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <SheetTitle className="truncate">{user.fullName}</SheetTitle>
                  <SheetDescription dir="ltr" className="truncate text-start">
                    {user.email}
                  </SheetDescription>
                </div>
              </div>
            </SheetHeader>
            <div className="flex-1 overflow-y-auto px-4 py-2">
              <dl className="divide-y">
                <Row label={copy.role}>{roleLabel(user.role, t)}</Row>
                <Row label={copy.status}>
                  <UserStatusBadge isActive={user.isActive} activeLabel={t.admin.users.active} inactiveLabel={t.admin.users.inactive} />
                </Row>
                <Row label={copy.phone}>
                  {user.phone ? <span dir="ltr">{user.phone}</span> : <span className="text-muted-foreground">{copy.noPhone}</span>}
                </Row>
                <Row label={copy.language}>
                  {user.locale === 'ar' || user.locale === 'fr' ? t.admin.users.languages[user.locale] : user.locale}
                </Row>
                <Row label={copy.lastLogin}>{user.lastLoginAt ? formatDateTime(locale, user.lastLoginAt) : t.common.never}</Row>
                <Row label={copy.created}>{formatDateTime(locale, user.createdAt)}</Row>
                <Row label={copy.updated}>{formatDateTime(locale, user.updatedAt)}</Row>
              </dl>
            </div>
            {actions ? (
              <>
                <Separator />
                <div className="flex flex-wrap gap-2 p-4">{actions}</div>
              </>
            ) : null}
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
};
