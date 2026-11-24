'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCwIcon, ServerCrashIcon } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { StatusScreen } from '@/components/feedback/status-screen';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { loginPath } from '../redirects';
import { restoreSession } from '../session/session-store';
import { useSession } from '../use-session';

const RESTORE_KEY = ['auth', 'restore'] as const;

/**
 * Renders the back office only once a session exists.
 *
 * - On first mount the HttpOnly refresh cookie is exchanged for an access token.
 *   A network failure there shows a retry screen rather than a false "signed out".
 * - Whenever the session ends (expiry, sign-out, revocation elsewhere) cached
 *   data is dropped and the user is sent to sign in, returning here afterwards.
 *
 * This is a UX boundary: every request is still authorized by the API.
 */
export const AuthGate = ({ children }: { children: ReactNode }): ReactNode => {
  const session = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { locale, t } = useI18n();

  const restore = useQuery({
    queryKey: RESTORE_KEY,
    queryFn: restoreSession,
    enabled: session.status === 'unknown',
    retry: false,
    staleTime: Infinity,
  });

  useEffect(() => {
    if (session.status !== 'anonymous') return;
    queryClient.clear();
    const returnTo = session.reason === 'signed-out' ? undefined : pathname;
    router.replace(loginPath(locale, returnTo));
  }, [session, pathname, locale, router, queryClient]);

  if (restore.isError && session.status === 'unknown') {
    return (
      <StatusScreen icon={ServerCrashIcon} title={t.admin.loadError.title} body={errorMessage(restore.error, t.errors)}>
        <Button onClick={() => void restore.refetch()}>
          <RefreshCwIcon data-icon="inline-start" />
          {t.common.retry}
        </Button>
      </StatusScreen>
    );
  }

  if (session.status !== 'authenticated') {
    return (
      <div role="status" className="flex min-h-dvh items-center justify-center gap-3 text-muted-foreground">
        <Spinner />
        <span>{t.auth.checkingSession}</span>
      </div>
    );
  }

  return children;
};
