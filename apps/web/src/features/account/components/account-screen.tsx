'use client';

import type { ReactNode } from 'react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { initials, roleLabel } from '@/features/admin/labels';
import { useCurrentUser } from '@/features/auth/use-session';
import { formatDateTime } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { ChangePasswordCard } from './change-password-card';
import { SessionsCard } from './sessions-card';

export const AccountScreen = (): ReactNode => {
  const user = useCurrentUser();
  const { locale, t } = useI18n();
  const copy = t.admin.account;
  const languageName = user.locale === 'ar' || user.locale === 'fr' ? t.admin.users.languages[user.locale] : user.locale;

  const details: ReadonlyArray<{ label: string; value: ReactNode }> = [
    { label: copy.email, value: <span dir="ltr">{user.email}</span> },
    { label: copy.phone, value: user.phone ? <span dir="ltr">{user.phone}</span> : <span className="text-muted-foreground">{copy.noPhone}</span> },
    { label: copy.role, value: roleLabel(user.role, t) },
    { label: copy.language, value: languageName },
    { label: copy.lastLogin, value: user.lastLoginAt ? formatDateTime(locale, user.lastLoginAt) : t.common.never },
  ];

  return (
    <>
      <AdminPageHeader title={copy.title} lead={copy.lead} />
      <div className="grid items-start gap-6 lg:grid-cols-[22rem_1fr]">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-3">
              <Avatar className="size-12">
                <AvatarFallback className="bg-primary font-semibold text-primary-foreground">{initials(user.fullName)}</AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <CardTitle className="truncate">{user.fullName}</CardTitle>
                <CardDescription>{copy.profileTitle}</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <dl className="divide-y text-sm">
              {details.map((detail) => (
                <div key={detail.label} className="flex flex-col gap-0.5 py-2.5">
                  <dt className="text-xs text-muted-foreground">{detail.label}</dt>
                  <dd className="min-w-0 truncate font-medium">{detail.value}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-xs text-muted-foreground">{copy.profileNote}</p>
          </CardContent>
        </Card>
        <div className="flex flex-col gap-6">
          <ChangePasswordCard />
          <SessionsCard />
        </div>
      </div>
    </>
  );
};
