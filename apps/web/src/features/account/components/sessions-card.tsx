'use client';

import type { SessionResponse } from '@nuvora/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LaptopIcon, LogOutIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/feedback/confirm-dialog';
import { StatusBadge } from '@/components/feedback/status-badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { QueryError } from '@/features/admin/components/query-error';
import { forgetSession } from '@/features/auth/session/session-store';
import { fill, formatDateTime } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { accountApi, accountKeys } from '../api';
import { describeUserAgent } from '../user-agent';

const SKELETON_KEYS = ['first', 'second'] as const;

/** Current device first, then most recent sign-in first. */
const sortSessions = (sessions: readonly SessionResponse[]): SessionResponse[] =>
  [...sessions].sort((a, b) => Number(b.current) - Number(a.current) || b.createdAt.localeCompare(a.createdAt));

export const SessionsCard = (): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.account;
  const queryClient = useQueryClient();
  const [confirmAll, setConfirmAll] = useState(false);
  const sessions = useQuery({ queryKey: accountKeys.sessions, queryFn: accountApi.sessions });

  const revoke = useMutation({
    mutationFn: (sessionId: string) => accountApi.revokeSession(sessionId),
    onSuccess: async () => {
      toast.success(copy.revoked);
      await queryClient.invalidateQueries({ queryKey: accountKeys.sessions });
    },
    onError: (error) => toast.error(errorMessage(error, t.errors)),
  });

  const signOutEverywhere = useMutation({
    mutationFn: accountApi.logoutEverywhere,
    // Every session, this one included, is revoked server-side: end the local one too.
    onSuccess: () => forgetSession('signed-out'),
    onError: (error) => toast.error(errorMessage(error, t.errors)),
  });

  const deviceName = (session: SessionResponse): string => {
    const device = describeUserAgent(session.userAgent);
    return device ? fill(copy.deviceOn, device) : copy.unknownDevice;
  };

  const renderList = (): ReactNode => {
    if (sessions.isError) return <QueryError error={sessions.error} onRetry={() => void sessions.refetch()} />;
    if (sessions.isPending) return SKELETON_KEYS.map((key) => <Skeleton key={key} className="h-16 w-full" />);
    return (
      <ul className="divide-y rounded-lg border">
        {sortSessions(sessions.data).map((session) => {
          const name = deviceName(session);
          const isRevoking = revoke.isPending && revoke.variables === session.id;
          return (
            <li key={session.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <LaptopIcon aria-hidden className="size-5 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  {name}
                  {session.current ? <StatusBadge tone="primary">{copy.thisDevice}</StatusBadge> : null}
                </p>
                <p className="tabular text-xs text-muted-foreground">
                  {copy.signedIn} {formatDateTime(locale, session.createdAt)}
                  {session.ipAddress ? (
                    <>
                      {' · '}
                      {copy.ipAddress} <span dir="ltr">{session.ipAddress}</span>
                    </>
                  ) : null}
                </p>
              </div>
              {session.current ? null : (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isRevoking}
                  onClick={() => revoke.mutate(session.id)}
                  aria-label={fill(copy.revokeLabel, { device: name })}
                >
                  {isRevoking ? <Spinner data-icon="inline-start" /> : null}
                  {copy.revoke}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.sessionsTitle}</CardTitle>
        <CardDescription>{copy.sessionsLead}</CardDescription>
        <CardAction>
          <Button variant="destructive" size="sm" onClick={() => setConfirmAll(true)}>
            <LogOutIcon data-icon="inline-start" />
            {copy.signOutAll}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">{renderList()}</CardContent>
      <ConfirmDialog
        open={confirmAll}
        onOpenChange={setConfirmAll}
        title={copy.signOutAllTitle}
        description={copy.signOutAllBody}
        confirmLabel={copy.signOutAllAction}
        destructive
        isPending={signOutEverywhere.isPending}
        onConfirm={() => signOutEverywhere.mutate()}
      />
    </Card>
  );
};
