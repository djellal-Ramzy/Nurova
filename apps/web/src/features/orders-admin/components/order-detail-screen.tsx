'use client';

import type { AdminOrderDetail, AdminOrderTimelineEntry, OrderAction, ShipmentStatus } from '@nuvora/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftIcon, PencilIcon } from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { QueryError } from '@/features/admin/components/query-error';
import { hasPermission, useCurrentUser } from '@/features/auth/use-session';
import { localizePath } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { fill, formatDateTime, formatPrice } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { ordersApi, ordersKeys } from '../api';
import { actionButtons, errorCodeOf, isStaleOrder, type ActionButton } from '../model';
import { OrderActionDialog } from './order-action-dialog';
import { OrderEditDialog } from './order-edit-dialog';
import { RISK_VARIANT, STATUS_VARIANT } from './orders-screen';
import { RecordReturnDialog } from '@/features/returns-admin/components/record-return-dialog';
import { returnHref } from '@/features/returns-admin/components/returns-screen';

type OrdersCopy = Dictionary['admin']['orders'];

/** An API error in the orders vocabulary when there is one, the generic message otherwise. */
export const orderErrorMessage = (error: unknown, t: Dictionary): string => {
  const code = errorCodeOf(error);
  const known = t.admin.orders.errors as Readonly<Record<string, string>>;
  return code && known[code] ? known[code] : errorMessage(error, t.errors);
};

/** One order for staff: status and actions, customer, delivery, lines, risk, shipments, history, notes. */
export const OrderDetailScreen = ({ id }: { id: string }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.orders;
  const order = useQuery({ queryKey: ordersKeys.detail(id), queryFn: () => ordersApi.detail(id) });
  const [stale, setStale] = useState(false);

  const back = (
    <Button variant="ghost" size="sm" className="self-start" render={<Link href={localizePath(locale, '/admin/orders')} />} nativeButton={false}>
      <ArrowLeftIcon data-icon="inline-start" aria-hidden className="rtl:rotate-180" />
      {copy.back}
    </Button>
  );

  if (order.isPending) return <div className="flex flex-col gap-4">{back}<Skeleton className="h-96 w-full rounded-xl" /></div>;
  if (order.error) return <div className="flex flex-col gap-4">{back}<QueryError error={order.error} onRetry={() => void order.refetch()} /></div>;

  const reload = (): void => {
    setStale(false);
    void order.refetch();
  };

  return (
    <div className="flex flex-col gap-6">
      {back}
      <OrderHeader order={order.data} onStale={() => setStale(true)} />
      {stale ? (
        <Alert variant="destructive">
          <AlertTitle>{copy.stale.title}</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-2">
            {copy.stale.body}
            <Button size="sm" variant="outline" onClick={reload}>{copy.stale.reload}</Button>
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <ItemsCard order={order.data} copy={copy} />
          <TimelineCard order={order.data} copy={copy} />
        </div>
        <div className="flex flex-col gap-6">
          <CustomerCard order={order.data} copy={copy} />
          <RiskCard order={order.data} copy={copy} />
          <ShipmentsCard order={order.data} copy={copy} />
          <ReturnsCard order={order.data} />
          <NoteCard order={order.data} copy={copy} />
        </div>
      </div>
    </div>
  );
};

/** Destructive actions in red, confirmation as the main button, the rest outlined. */
const buttonVariant = (button: ActionButton): 'destructive' | 'default' | 'outline' => {
  if (button.destructive) return 'destructive';
  return button.action === 'confirm' ? 'default' : 'outline';
};

const OrderHeader = ({ order, onStale }: { order: AdminOrderDetail; onStale: () => void }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.orders;
  const [action, setAction] = useState<OrderAction | null>(null);
  const [editing, setEditing] = useState(false);
  const [recordingReturn, setRecordingReturn] = useState(false);
  const buttons = actionButtons(order.allowedActions);

  return (
    <>
      <AdminPageHeader
        title={order.orderNumber}
        lead={fill(copy.detail.placed, { date: formatDateTime(locale, order.createdAt) })}
        actions={
          order.editable ? (
            <Button variant="outline" onClick={() => setEditing(true)}>
              <PencilIcon data-icon="inline-start" />
              {copy.detail.edit}
            </Button>
          ) : null
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={STATUS_VARIANT[order.status]}>{copy.statuses[order.status]}</Badge>
        <Badge variant={order.confirmationStatus === 'manual_review' ? 'destructive' : 'outline'}>{copy.confirmationStatuses[order.confirmationStatus]}</Badge>
        <Badge variant="outline">{copy.paymentStatuses[order.paymentStatus]}</Badge>
        {order.callbackAt ? <Badge variant="secondary">{fill(copy.detail.callback, { date: formatDateTime(locale, order.callbackAt) })}</Badge> : null}
        {order.holdReason ? <Badge variant="destructive">{fill(copy.detail.held, { reason: order.holdReason })}</Badge> : null}
      </div>
      <div className="flex flex-wrap gap-2">
        {buttons.length === 0 && !order.returnable ? <p className="text-sm text-muted-foreground">{copy.detail.noActions}</p> : null}
        {buttons.map((button) => (
          <Button key={button.action} variant={buttonVariant(button)} onClick={() => setAction(button.action)}>
            {copy.actions[button.action]}
          </Button>
        ))}
        {order.returnable ? (
          <Button variant="outline" onClick={() => setRecordingReturn(true)}>
            {t.admin.returns.record.open}
          </Button>
        ) : null}
      </div>
      <OrderActionDialog order={order} action={action} onClose={() => setAction(null)} onStale={onStale} />
      <RecordReturnDialog order={order} open={recordingReturn} onClose={() => setRecordingReturn(false)} />
      {editing ? <OrderEditDialog order={order} onClose={() => setEditing(false)} onStale={onStale} /> : null}
    </>
  );
};

const money = (locale: Parameters<typeof formatPrice>[0], value: string): string => formatPrice(locale, Number(value));

const ItemsCard = ({ order, copy }: { order: AdminOrderDetail; copy: OrdersCopy }): ReactNode => {
  const { locale } = useI18n();
  const rows: [string, string][] = [
    [copy.detail.subtotal, order.totals.subtotal],
    ...(Number(order.totals.discountTotal) > 0 ? ([[copy.detail.discount, `-${order.totals.discountTotal}`]] as [string, string][]) : []),
    [copy.detail.shippingFee, order.totals.shippingFee],
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.detail.items}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{copy.detail.items}</TableHead>
              <TableHead className="text-end">{copy.edit.quantity}</TableHead>
              <TableHead className="text-end">{copy.detail.total}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {order.items.map((item) => (
              <TableRow key={item.id}>
                <TableCell>
                  <div dir="auto" className="font-medium">{item.productTitle}</div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    {item.variantTitle ? <span dir="auto">{item.variantTitle}</span> : null}
                    <span dir="ltr">{item.sku}</span>
                    {item.weightIsDefault ? (
                      <Badge variant="secondary" title={copy.detail.defaultWeightHint}>
                        {copy.detail.defaultWeight}
                      </Badge>
                    ) : null}
                  </div>
                </TableCell>
                <TableCell className="text-end tabular-nums">
                  {item.quantity} × {money(locale, item.unitPrice)}
                </TableCell>
                <TableCell className="text-end tabular-nums">{money(locale, item.lineTotal)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <dl className="ms-auto grid w-full max-w-xs grid-cols-2 gap-1 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-end tabular-nums">{money(locale, value)}</dd>
            </div>
          ))}
          <dt className="font-semibold">{copy.detail.total}</dt>
          <dd className="text-end font-semibold tabular-nums">{money(locale, order.totals.total)}</dd>
          <dt className="text-muted-foreground">{copy.detail.cod}</dt>
          <dd className="text-end tabular-nums">{money(locale, order.totals.codAmount)}</dd>
        </dl>
        {order.customerNote ? (
          <div className="rounded-md bg-muted/50 p-3 text-sm">
            <div className="text-xs text-muted-foreground">{copy.detail.customerNote}</div>
            <p dir="auto">{order.customerNote}</p>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
};

const CustomerCard = ({ order, copy }: { order: AdminOrderDetail; copy: OrdersCopy }): ReactNode => (
  <Card>
    <CardHeader>
      <CardTitle>{copy.detail.customer}</CardTitle>
    </CardHeader>
    <CardContent className="flex flex-col gap-3 text-sm">
      <div>
        <div dir="auto" className="font-medium">{order.customer.fullName}</div>
        <a href={`tel:${order.customer.phone}`} dir="ltr" className="block tabular-nums underline-offset-4 hover:underline">
          {order.customer.phone}
        </a>
        {order.customer.phoneAlt ? (
          <a href={`tel:${order.customer.phoneAlt}`} dir="ltr" className="block tabular-nums text-muted-foreground underline-offset-4 hover:underline">
            {order.customer.phoneAlt}
          </a>
        ) : null}
        {order.phoneVerifiedAt ? <Badge variant="outline" className="mt-1">{copy.detail.phoneVerified}</Badge> : null}
        <div className="mt-1 text-xs text-muted-foreground">
          {fill(copy.detail.orders, { total: order.customer.totalOrders, delivered: order.customer.deliveredOrders, refused: order.customer.refusedOrders })}
        </div>
      </div>
      <div>
        <div className="text-xs text-muted-foreground">{copy.detail.delivery}</div>
        <div>{copy.deliveryModes[order.delivery.mode]}{order.delivery.providerName ? ` · ${order.delivery.providerName}` : ''}</div>
        <div>{[order.delivery.wilayaName, order.delivery.communeName].filter(Boolean).join(' · ')}</div>
        {order.delivery.stopDeskName ? <div>{order.delivery.stopDeskName}</div> : null}
        {order.delivery.addressLine ? <div dir="auto">{order.delivery.addressLine}</div> : null}
      </div>
    </CardContent>
  </Card>
);

const RiskCard = ({ order, copy }: { order: AdminOrderDetail; copy: OrdersCopy }): ReactNode => (
  <Card>
    <CardHeader>
      <CardTitle className="flex items-center gap-2">
        {copy.detail.risk}
        {order.risk.level ? <Badge variant={RISK_VARIANT[order.risk.level]}>{copy.riskLevels[order.risk.level]}</Badge> : null}
      </CardTitle>
    </CardHeader>
    <CardContent className="text-sm">
      {order.risk.level === null ? <p className="text-muted-foreground">{copy.detail.noRisk}</p> : null}
      {order.risk.score !== null ? <p className="text-xs text-muted-foreground">{fill(copy.detail.score, { score: order.risk.score })}</p> : null}
      <ul className="mt-2 flex flex-col gap-1">
        {order.risk.reasons.map((reason) => (
          <li key={reason.key} className="flex justify-between gap-2">
            <span>{copy.riskRules[reason.key]}</span>
            <span className="tabular-nums text-muted-foreground" dir="ltr">
              {reason.weight > 0 ? `+${reason.weight}` : reason.weight}
            </span>
          </li>
        ))}
      </ul>
    </CardContent>
  </Card>
);

/** The order's returns, each a link to receive, inspect or approve it. */
const ReturnsCard = ({ order }: { order: AdminOrderDetail }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.returns;
  if (order.returns.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.title}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {order.returns.map((row) => (
          <div key={row.id} className="flex flex-wrap items-center justify-between gap-2">
            <span>{copy.kinds[row.kind]}</span>
            <Badge variant="outline">{copy.statuses[row.status]}</Badge>
            <Link href={returnHref(locale, row.id)} className="text-xs underline-offset-4 hover:underline">{copy.record.view}</Link>
          </div>
        ))}
      </CardContent>
    </Card>
  );
};

const ShipmentsCard = ({ order, copy }: { order: AdminOrderDetail; copy: OrdersCopy }): ReactNode => (
  <Card>
    <CardHeader>
      <CardTitle>{copy.detail.shipments}</CardTitle>
    </CardHeader>
    <CardContent className="flex flex-col gap-3 text-sm">
      {order.shipments.length === 0 ? <p className="text-muted-foreground">{copy.detail.noShipments}</p> : null}
      {order.shipments.map((shipment) => (
        <div key={shipment.id} className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <span>{shipment.providerName}</span>
            <Badge variant="outline">{copy.shipmentStatuses[shipment.status]}</Badge>
          </div>
          {shipment.trackingNumber && shipment.trackingUrl ? (
            <a href={shipment.trackingUrl} target="_blank" rel="noreferrer" className="text-xs underline-offset-4 hover:underline" dir="ltr">
              {fill(copy.detail.tracking, { number: shipment.trackingNumber })}
            </a>
          ) : null}
          {shipment.trackingNumber && !shipment.trackingUrl ? (
            <span className="text-xs text-muted-foreground" dir="ltr">{fill(copy.detail.tracking, { number: shipment.trackingNumber })}</span>
          ) : null}
        </div>
      ))}
    </CardContent>
  </Card>
);

const timelineText = (entry: AdminOrderTimelineEntry, copy: OrdersCopy): string => {
  if (entry.kind === 'status') {
    const labels: Readonly<Record<string, string>> = { ...copy.statuses, ...copy.confirmationStatuses, ...copy.paymentStatuses };
    const reason = entry.reasonCode ? ` (${(copy.cancelReasons as Readonly<Record<string, string>>)[entry.reasonCode] ?? entry.reasonCode})` : '';
    return `${copy.timeline.fields[entry.field]}: ${labels[entry.to] ?? entry.to}${reason}`;
  }
  if (entry.kind === 'call') return fill(copy.timeline.call, { attempt: entry.attemptNo, outcome: (copy.timeline.callOutcomes as Readonly<Record<string, string>>)[entry.outcome] ?? entry.outcome });
  if (entry.kind === 'note') return copy.timeline.note;
  return fill(copy.timeline.shipment, { status: copy.shipmentStatuses[entry.status as ShipmentStatus] ?? entry.status });
};

const timelineDetail = (entry: AdminOrderTimelineEntry, copy: OrdersCopy): string | null => {
  if (entry.kind === 'status') return [entry.actorName ? fill(copy.timeline.by, { name: entry.actorName }) : copy.timeline.sources[entry.source as keyof OrdersCopy['timeline']['sources']], entry.comment].filter(Boolean).join(' · ') || null;
  if (entry.kind === 'call') return [entry.agentName ? fill(copy.timeline.by, { name: entry.agentName }) : null, entry.durationSec ? fill(copy.timeline.duration, { seconds: entry.durationSec }) : null, entry.note].filter(Boolean).join(' · ') || null;
  if (entry.kind === 'note') return [entry.body, entry.authorName ? fill(copy.timeline.by, { name: entry.authorName }) : null].filter(Boolean).join(' · ');
  return [entry.description, entry.location].filter(Boolean).join(' · ') || null;
};

const TimelineCard = ({ order, copy }: { order: AdminOrderDetail; copy: OrdersCopy }): ReactNode => {
  const { locale } = useI18n();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.detail.timeline}</CardTitle>
      </CardHeader>
      <CardContent>
        <ol className="flex flex-col gap-3 border-s ps-4">
          {order.timeline.toReversed().map((entry, index) => {
            const detail = timelineDetail(entry, copy);
            return (
              <li key={`${entry.at}-${entry.kind}-${index}`} className="text-sm">
                <div className="font-medium">{timelineText(entry, copy)}</div>
                {detail ? <div dir="auto" className="text-muted-foreground">{detail}</div> : null}
                <time className="text-xs text-muted-foreground" dateTime={entry.at}>{formatDateTime(locale, entry.at)}</time>
              </li>
            );
          })}
        </ol>
      </CardContent>
    </Card>
  );
};

const NOTE_MAX_LENGTH = 1000;

const NoteCard = ({ order, copy }: { order: AdminOrderDetail; copy: OrdersCopy }): ReactNode => {
  const { t } = useI18n();
  const client = useQueryClient();
  const canWrite = hasPermission(useCurrentUser(), 'orders.write');
  const [body, setBody] = useState('');
  const add = useMutation({
    mutationFn: () => ordersApi.addNote(order.id, body.trim()),
    onSuccess: async () => {
      setBody('');
      toast.success(copy.detail.noteAdded);
      await client.invalidateQueries({ queryKey: ordersKeys.detail(order.id) });
    },
    onError: (error) => toast.error(orderErrorMessage(error, t)),
  });
  if (!canWrite) return null;
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (body.trim()) add.mutate();
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.detail.notes}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="flex flex-col gap-2">
          <Textarea value={body} maxLength={NOTE_MAX_LENGTH} onChange={(event) => setBody(event.target.value)} placeholder={copy.detail.notePlaceholder} aria-label={copy.detail.notes} dir="auto" />
          <Button type="submit" variant="outline" className="self-start" disabled={!body.trim() || add.isPending}>
            {copy.detail.addNote}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
};

export { isStaleOrder };
