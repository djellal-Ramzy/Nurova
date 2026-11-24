'use client';

import type { PermissionKey } from '@nuvora/contracts';
import { LockIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { StatusScreen } from '@/components/feedback/status-screen';
import { buttonVariants } from '@/components/ui/button';
import { localizePath } from '@/i18n/config';
import { useI18n } from '@/i18n/i18n-provider';
import { usePermission } from '../use-session';

type RequirePermissionProps = { permissions: readonly PermissionKey[]; children: ReactNode };

/** Page-level gate: shows a forbidden state instead of a page the user cannot use. */
export const RequirePermission = ({ permissions, children }: RequirePermissionProps): ReactNode => {
  const allowed = usePermission(...permissions);
  const { locale, t } = useI18n();
  if (allowed) return children;
  return (
    <StatusScreen icon={LockIcon} title={t.admin.forbidden.title} body={t.admin.forbidden.body}>
      <Link href={localizePath(locale, '/admin')} className={buttonVariants({ variant: 'outline' })}>
        {t.admin.forbidden.action}
      </Link>
    </StatusScreen>
  );
};

/** Inline gate for a single control. Renders nothing without the permission. */
export const Can = ({ permissions, children }: RequirePermissionProps): ReactNode =>
  usePermission(...permissions) ? children : null;
