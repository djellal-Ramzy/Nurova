'use client';

import { RETURN_CONDITIONS, type ReturnCondition, type ReturnListItem, type ReturnStatus, type ReturnView } from '@nuvora/contracts';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { QueryError } from '@/features/admin/components/query-error';
import { hasPermission, useCurrentUser } from '@/features/auth/use-session';
import { orderHref } from '@/features/orders-admin/components/orders-screen';
import { errorCodeOf } from '@/features/orders-admin/model';
import { FilterSelect } from '@/features/products/components/filter-select';
import { localizePath } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { fill, formatDateTime } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { returnsApi, returnsKeys } from '../api';
import { approvalSummary, canTakeStep, inspectionDraftOf, inspectionRequestOf, isInspectable, nextStep, type InspectionDraft } from '../model';

export const RETURN_PARAM = 'return';
const FILTER_PARAM = 'show';
type ListFilter = 'open' | 'all';

const STATUS_VARIANT: Readonly<Record<ReturnStatus, 'default' | 'secondary' | 'outline' | 'destructive'>> = {
  announced: 'outline',
  in_transit: 'outline',
  received: 'secondary',
  inspected: 'default',
  restocked: 'outline',
  written_off: 'outline',
};

export const returnHref = (locale: Parameters<typeof localizePath>[0], id: string): string => `${localizePath(locale, '/admin/returns')}?${RETURN_PARAM}=${encodeURIComponent(id)}`;

/** An API error in the returns vocabulary when there is one, the generic message otherwise. */
export const returnErrorMessage = (error: unknown, t: Dictionary): string => {
  const code = errorCodeOf(error);
  const known = t.admin.returns.errors as Readonly<Record<string, string>>;
  return code && known[code] ? known[code] : errorMessage(error, t.errors);
};

/** /admin/returns: the list, or one return when ?return= is set. */
export const ReturnsRoute = (): ReactNode => {
  const id = useSearchParams().get(RETURN_PARAM);
  return id ? <ReturnDetailScreen id={id} /> : <ReturnsScreen />;
};

const ReturnsScreen = (): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.returns;
  const router = useRouter();
  const pathname = usePathname();
  const filter: ListFilter = useSearchParams().get(FILTER_PARAM) === 'all' ? 'all' : 'open';
  const query = filter === 'open' ? { status: 'open' as const } : {};
  const returns = useQuery({ queryKey: returnsKeys.list(query), queryFn: () => returnsApi.list(query), placeholderData: keepPreviousData });

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={copy.title} lead={copy.lead} />
      <Tabs value={filter} onValueChange={(next) => router.replace(next === 'all' ? `${pathname}?${FILTER_PARAM}=all` : pathname, { scroll: false })}>
        <TabsList aria-label={copy.filters.label}>
          <TabsTrigger value="open">{copy.filters.open}</TabsTrigger>
          <TabsTrigger value="all">{copy.filters.all}</TabsTrigger>
        </TabsList>
      </Tabs>
      {returns.isPending ? <Skeleton className="h-40 w-full" /> : null}
      {returns.error ? <QueryError error={returns.error} onRetry={() => void returns.refetch()} /> : null}
      {returns.data?.items.length === 0 ? <p className="text-sm text-muted-foreground">{copy.empty}</p> : null}
      {returns.data && returns.data.items.length > 0 ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{copy.columns.order}</TableHead>
              <TableHead>{copy.columns.kind}</TableHead>
              <TableHead>{copy.columns.status}</TableHead>
              <TableHead className="text-end">{copy.columns.lines}</TableHead>
              <TableHead>{copy.columns.created}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {returns.data.items.map((item) => (
              <ReturnRow key={item.id} item={item} />
            ))}
          </TableBody>
        </Table>
      ) : null}
    </div>
  );
};

const ReturnRow = ({ item }: { item: ReturnListItem }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.returns;
  return (
    <TableRow>
      <TableCell>
        <Link href={returnHref(locale, item.id)} className="font-medium tabular-nums underline-offset-4 hover:underline" dir="ltr">
          {item.orderNumber}
        </Link>
      </TableCell>
      <TableCell>{copy.kinds[item.kind]}</TableCell>
      <TableCell>
        <Badge variant={STATUS_VARIANT[item.status]}>{copy.statuses[item.status]}</Badge>
      </TableCell>
      <TableCell className="text-end tabular-nums">{item.itemCount}</TableCell>
      <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(locale, item.createdAt)}</TableCell>
    </TableRow>
  );
};

/** One return: its lines, then the next step (receive → inspect → approve) for whoever may take it. */
const ReturnDetailScreen = ({ id }: { id: string }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.returns;
  const detail = useQuery({ queryKey: returnsKeys.detail(id), queryFn: () => returnsApi.detail(id) });

  const back = (
    <Button variant="ghost" size="sm" className="self-start" render={<Link href={localizePath(locale, '/admin/returns')} />} nativeButton={false}>
      <ArrowLeftIcon data-icon="inline-start" aria-hidden className="rtl:rotate-180" />
      {copy.back}
    </Button>
  );
  if (detail.isPending) return <div className="flex flex-col gap-4">{back}<Skeleton className="h-96 w-full rounded-xl" /></div>;
  if (detail.error) return <div className="flex flex-col gap-4">{back}<QueryError error={detail.error} onRetry={() => void detail.refetch()} /></div>;
  const view = detail.data;
  // Remounted per saved version so the inspection form starts from the stored conditions.
  return (
    <div className="flex flex-col gap-6">
      {back}
      <AdminPageHeader
        title={fill(copy.detail.title, { order: view.orderNumber })}
        lead={[copy.kinds[view.kind], view.reason ? (copy.reasons as Readonly<Record<string, string>>)[view.reason] ?? view.reason : null].filter(Boolean).join(' · ')}
        actions={
          <Button variant="outline" render={<Link href={orderHref(locale, view.orderId)} />} nativeButton={false}>
            {copy.detail.order}
          </Button>
        }
      />
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <Badge variant={STATUS_VARIANT[view.status]}>{copy.statuses[view.status]}</Badge>
        {view.receivedAt ? <span>{fill(copy.detail.received, { date: formatDateTime(locale, view.receivedAt) })}</span> : null}
        {view.inspectedAt ? <span>{fill(copy.detail.inspected, { date: formatDateTime(locale, view.inspectedAt) })}</span> : null}
        {view.approvedAt ? <span>{fill(copy.detail.approved, { date: formatDateTime(locale, view.approvedAt), name: view.approvedByName ?? '—' })}</span> : null}
      </div>
      <ReturnLines key={`${view.status}:${view.inspectedAt ?? ''}`} view={view} />
      {view.note ? (
        <Card>
          <CardHeader>
            <CardTitle>{copy.detail.note}</CardTitle>
          </CardHeader>
          <CardContent className="whitespace-pre-wrap text-sm" dir="auto">{view.note}</CardContent>
        </Card>
      ) : null}
    </div>
  );
};

/** After every step: the list and this return reloaded, and the order (its status may have moved). */
const useReturnStep = (view: ReturnView, run: () => Promise<ReturnView>, success: string, onDone?: () => void) => {
  const { t } = useI18n();
  const client = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: (updated) => {
      client.setQueryData(returnsKeys.detail(view.id), updated);
      void client.invalidateQueries({ queryKey: returnsKeys.all });
      void client.invalidateQueries({ queryKey: ['admin-orders'] });
      toast.success(success);
      onDone?.();
    },
    onError: (error) => toast.error(returnErrorMessage(error, t)),
  });
};

const ReturnLines = ({ view }: { view: ReturnView }): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.returns;
  const user = useCurrentUser();
  const permissions = { write: hasPermission(user, 'orders.write'), approve: hasPermission(user, 'inventory.adjust') };
  const editing = isInspectable(view.status) && permissions.write;
  const [draft, setDraft] = useState<InspectionDraft>(() => inspectionDraftOf(view));
  const [approving, setApproving] = useState(false);
  const step = nextStep(view.status);
  const allowed = step !== null && canTakeStep(step, permissions);
  const inspection = inspectionRequestOf(draft);

  const receive = useReturnStep(view, () => returnsApi.receive(view.id), copy.steps.received);
  const inspect = useReturnStep(view, () => returnsApi.inspect(view.id, inspection ?? { items: [] }), copy.steps.inspected);
  const approve = useReturnStep(view, () => returnsApi.approve(view.id), copy.steps.approved, () => setApproving(false));
  const conditionOptions = RETURN_CONDITIONS.map((value) => ({ value, label: copy.conditions[value] }));
  const summary = approvalSummary(view);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.detail.lines}</CardTitle>
        {step === 'receive' ? <CardDescription>{copy.steps.receiveLead}</CardDescription> : null}
        {editing ? <CardDescription>{copy.steps.inspectLead}</CardDescription> : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{copy.detail.lines}</TableHead>
              <TableHead className="text-end">{copy.detail.quantity}</TableHead>
              <TableHead>{copy.detail.condition}</TableHead>
              <TableHead>{copy.detail.result}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {view.items.map((item) => {
              const condition = draft[item.id] ?? '';
              return (
                <TableRow key={item.id}>
                  <TableCell>
                    <div dir="auto">{item.title}</div>
                    <div className="text-xs text-muted-foreground" dir="ltr">{item.sku}</div>
                  </TableCell>
                  <TableCell className="text-end tabular-nums">{item.quantity}</TableCell>
                  <TableCell className="min-w-40">
                    {editing ? (
                      <FilterSelect<ReturnCondition>
                        id={`condition-${item.id}`}
                        label={copy.detail.condition}
                        value={condition}
                        options={conditionOptions}
                        anyLabel={copy.choose}
                        onChange={(next) => setDraft((current) => ({ ...current, [item.id]: next }))}
                      />
                    ) : null}
                    {!editing && item.condition ? copy.conditions[item.condition] : null}
                    {!editing && !item.condition ? '—' : null}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{item.disposition ? copy.dispositions[item.disposition] : '—'}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>

        <div className="flex flex-wrap items-center gap-2">
          {step === 'receive' && allowed ? (
            <Button disabled={receive.isPending} onClick={() => receive.mutate()}>{copy.steps.receive}</Button>
          ) : null}
          {editing ? (
            <Button variant={step === 'approve' ? 'outline' : 'default'} disabled={!inspection || inspect.isPending} onClick={() => inspect.mutate()}>
              {copy.steps.inspect}
            </Button>
          ) : null}
          {step === 'approve' && allowed ? <Button onClick={() => setApproving(true)}>{copy.steps.approve}</Button> : null}
          {step === 'approve' && !permissions.approve ? <p className="text-sm text-muted-foreground">{copy.steps.needsApprover}</p> : null}
        </div>
      </CardContent>

      <AlertDialog open={approving} onOpenChange={(open) => !approve.isPending && setApproving(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{copy.steps.approveTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {fill(copy.steps.approveSummary, { restock: summary.restock, damaged: summary.damaged, writeOff: summary.writeOff })} {copy.steps.approveLead}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={approve.isPending}>{copy.steps.cancel}</AlertDialogCancel>
            <AlertDialogAction disabled={approve.isPending} onClick={() => approve.mutate()}>{copy.steps.approve}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
};
