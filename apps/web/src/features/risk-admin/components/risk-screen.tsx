'use client';

import {
  RISK_LEVEL_THRESHOLDS,
  RISK_OVERRIDES,
  RISK_RULE_MAX_WEIGHT,
  WATCHLIST_MAX_DAYS,
  WATCHLIST_SEVERITIES,
  type RiskRuleView,
  type WatchlistEntryView,
} from '@nuvora/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { QueryError } from '@/features/admin/components/query-error';
import { hasPermission, useCurrentUser } from '@/features/auth/use-session';
import { errorCodeOf } from '@/features/orders-admin/model';
import { FilterSelect } from '@/features/products/components/filter-select';
import type { Dictionary } from '@/i18n/dictionaries';
import { fill, formatDate } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { riskApi, riskKeys } from '../api';
import { EMPTY_WATCHLIST, looksLikePhone, reasonOk, ruleDraftOf, ruleProblems, ruleRequestOf, watchlistProblems, watchlistRequestOf, type OverrideChoice, type RuleDraft, type WatchlistDraft } from '../model';

const riskErrorMessage = (error: unknown, t: Dictionary): string => {
  const code = errorCodeOf(error);
  const known = t.admin.risk.errors as Readonly<Record<string, string>>;
  return code && known[code] ? known[code] : errorMessage(error, t.errors);
};

/** One risk change: toast, then every risk list refreshed. */
const useRiskMutation = <TInput, TResult>(run: (input: TInput) => Promise<TResult>, success: string, onDone?: () => void) => {
  const { t } = useI18n();
  const client = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: async () => {
      toast.success(success);
      onDone?.();
      await client.invalidateQueries({ queryKey: riskKeys.all });
    },
    onError: (error) => toast.error(riskErrorMessage(error, t)),
  });
};

/** Risk administration (spec §12): watchlist, trusted/blocked customers, scoring rules. Changes need customers.manage_risk. */
export const RiskScreen = (): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.risk;
  const canManage = hasPermission(useCurrentUser(), 'customers.manage_risk');
  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={copy.title} lead={copy.lead} />
      <Tabs defaultValue="watchlist">
        <TabsList>
          <TabsTrigger value="watchlist">{copy.tabs.watchlist}</TabsTrigger>
          <TabsTrigger value="overrides">{copy.tabs.overrides}</TabsTrigger>
          <TabsTrigger value="rules">{copy.tabs.rules}</TabsTrigger>
        </TabsList>
        <TabsContent value="watchlist" className="pt-4">
          <WatchlistTab canManage={canManage} />
        </TabsContent>
        <TabsContent value="overrides" className="pt-4">
          <OverridesTab canManage={canManage} />
        </TabsContent>
        <TabsContent value="rules" className="pt-4">
          <RulesTab canManage={canManage} />
        </TabsContent>
      </Tabs>
    </div>
  );
};

const WatchlistTab = ({ canManage }: { canManage: boolean }): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.risk;
  const [activeOnly, setActiveOnly] = useState(true);
  const [lifting, setLifting] = useState<WatchlistEntryView | null>(null);
  const entries = useQuery({ queryKey: riskKeys.watchlist(activeOnly), queryFn: () => riskApi.watchlist(activeOnly) });
  const status = (entry: WatchlistEntryView): string => {
    if (entry.liftedAt) return copy.watchlist.lifted;
    return entry.active ? copy.watchlist.active : copy.watchlist.expired;
  };

  return (
    <div className="flex flex-col gap-6">
      <p className="max-w-2xl text-sm text-muted-foreground">{fill(copy.watchlist.lead, { max: WATCHLIST_MAX_DAYS })}</p>
      {canManage ? <WatchlistForm /> : null}
      <Field orientation="horizontal">
        <Checkbox id="watchlist-active" checked={activeOnly} onCheckedChange={(on) => setActiveOnly(on === true)} />
        <FieldLabel htmlFor="watchlist-active">{copy.watchlist.activeOnly}</FieldLabel>
      </Field>
      {entries.isPending ? <Skeleton className="h-40 w-full" /> : null}
      {entries.error ? <QueryError error={entries.error} onRetry={() => void entries.refetch()} /> : null}
      {entries.data?.length === 0 ? <p className="text-sm text-muted-foreground">{copy.watchlist.empty}</p> : null}
      {entries.data && entries.data.length > 0 ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{copy.watchlist.columns.phone}</TableHead>
              <TableHead>{copy.watchlist.columns.reason}</TableHead>
              <TableHead>{copy.watchlist.columns.effect}</TableHead>
              <TableHead>{copy.watchlist.columns.until}</TableHead>
              <TableHead>{copy.watchlist.columns.by}</TableHead>
              <TableHead>{copy.watchlist.columns.status}</TableHead>
              {canManage ? <TableHead /> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.data.map((entry) => (
              <TableRow key={entry.id}>
                <TableCell dir="ltr" className="tabular-nums">{entry.phone}</TableCell>
                <TableCell dir="auto">
                  {entry.reason}
                  {entry.liftReason ? <div className="text-xs text-muted-foreground" dir="auto">{entry.liftReason}</div> : null}
                </TableCell>
                <TableCell>
                  <Badge variant={entry.severity === 'block_cod' ? 'destructive' : 'secondary'}>{copy.watchlist.severities[entry.severity]}</Badge>
                </TableCell>
                <TableCell>{formatDate(locale, entry.expiresAt)}</TableCell>
                <TableCell>{entry.addedByName ?? '—'}</TableCell>
                <TableCell>{status(entry)}</TableCell>
                {canManage ? (
                  <TableCell className="text-end">
                    {entry.active ? (
                      <Button size="sm" variant="outline" onClick={() => setLifting(entry)}>
                        {copy.watchlist.lift}
                      </Button>
                    ) : null}
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
      {lifting ? <LiftDialog entry={lifting} onClose={() => setLifting(null)} /> : null}
    </div>
  );
};

const WatchlistForm = (): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.risk;
  const [draft, setDraft] = useState<WatchlistDraft>(EMPTY_WATCHLIST);
  const [tried, setTried] = useState(false);
  const set = <K extends keyof WatchlistDraft>(key: K, value: WatchlistDraft[K]): void => setDraft((current) => ({ ...current, [key]: value }));
  const add = useRiskMutation(() => riskApi.addToWatchlist(watchlistRequestOf(draft)), copy.watchlist.added, () => {
    setDraft(EMPTY_WATCHLIST);
    setTried(false);
  });
  const problems = tried ? watchlistProblems(draft) : [];

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    setTried(true);
    if (watchlistProblems(draft).length === 0) add.mutate(undefined);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.watchlist.add}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field>
            <FieldLabel htmlFor="watchlist-phone">{copy.phone}</FieldLabel>
            <Input id="watchlist-phone" dir="ltr" inputMode="tel" value={draft.phone} onChange={(event) => set('phone', event.target.value)} aria-invalid={problems.includes('phone')} />
            {problems.includes('phone') ? <FieldError>{copy.problems.phone}</FieldError> : null}
          </Field>
          <Field className="lg:col-span-2">
            <FieldLabel htmlFor="watchlist-reason">{copy.reason}</FieldLabel>
            <Input id="watchlist-reason" dir="auto" value={draft.reason} onChange={(event) => set('reason', event.target.value)} aria-invalid={problems.includes('reason')} />
            {problems.includes('reason') ? <FieldError>{copy.problems.reason}</FieldError> : null}
          </Field>
          <Field>
            <FieldLabel htmlFor="watchlist-days">{copy.watchlist.days}</FieldLabel>
            <Input id="watchlist-days" dir="ltr" inputMode="numeric" value={draft.days} onChange={(event) => set('days', event.target.value.trim())} aria-invalid={problems.includes('days')} />
            {problems.includes('days') ? <FieldError>{fill(copy.problems.days, { max: WATCHLIST_MAX_DAYS })}</FieldError> : null}
          </Field>
          <FilterSelect id="watchlist-severity" label={copy.watchlist.severity} value={draft.severity} options={WATCHLIST_SEVERITIES.map((severity) => ({ value: severity, label: copy.watchlist.severities[severity] }))} onChange={(severity) => set('severity', severity || 'watch')} />
          <div className="flex items-end">
            <Button type="submit" disabled={add.isPending}>{copy.watchlist.add}</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
};

const LiftDialog = ({ entry, onClose }: { entry: WatchlistEntryView; onClose: () => void }): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.risk;
  const [reason, setReason] = useState('');
  const lift = useRiskMutation(() => riskApi.lift(entry.id, reason.trim()), copy.watchlist.lifted_, onClose);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{fill(copy.watchlist.liftTitle, { phone: entry.phone })}</DialogTitle>
          <DialogDescription>{copy.watchlist.liftLead}</DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="lift-reason">{copy.reason}</FieldLabel>
          <Input id="lift-reason" dir="auto" value={reason} onChange={(event) => setReason(event.target.value)} />
        </Field>
        <DialogFooter>
          <Button disabled={!reasonOk(reason) || lift.isPending} onClick={() => lift.mutate(undefined)}>
            {copy.watchlist.lift}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const OverridesTab = ({ canManage }: { canManage: boolean }): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.risk;
  const overrides = useQuery({ queryKey: riskKeys.overrides, queryFn: riskApi.overrides });
  const [phone, setPhone] = useState('');
  const [choice, setChoice] = useState<OverrideChoice>('trusted');
  const [reason, setReason] = useState('');
  const apply = useRiskMutation(() => riskApi.setOverride({ phone: phone.trim(), override: choice === 'none' ? null : choice, reason: reason.trim() }), copy.overrides.applied, () => {
    setPhone('');
    setReason('');
  });
  const ready = looksLikePhone(phone) && reasonOk(reason);

  return (
    <div className="flex flex-col gap-6">
      <p className="max-w-2xl text-sm text-muted-foreground">{copy.overrides.lead}</p>
      {canManage ? (
        <Card>
          <CardContent className="pt-6">
            <form
              className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (ready) apply.mutate(undefined);
              }}
            >
              <Field>
                <FieldLabel htmlFor="override-phone">{copy.phone}</FieldLabel>
                <Input id="override-phone" dir="ltr" inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} />
              </Field>
              <FilterSelect
                id="override-mark"
                label={copy.overrides.mark}
                value={choice}
                options={[...RISK_OVERRIDES, 'none' as const].map((value) => ({ value, label: copy.overrides.marks[value] }))}
                onChange={(value) => setChoice(value || 'trusted')}
              />
              <Field>
                <FieldLabel htmlFor="override-reason">{copy.reason}</FieldLabel>
                <Input id="override-reason" dir="auto" value={reason} onChange={(event) => setReason(event.target.value)} />
              </Field>
              <div className="flex items-end">
                <Button type="submit" disabled={!ready || apply.isPending}>{copy.overrides.apply}</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}
      {overrides.isPending ? <Skeleton className="h-32 w-full" /> : null}
      {overrides.error ? <QueryError error={overrides.error} onRetry={() => void overrides.refetch()} /> : null}
      {overrides.data?.length === 0 ? <p className="text-sm text-muted-foreground">{copy.overrides.empty}</p> : null}
      {overrides.data && overrides.data.length > 0 ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{copy.overrides.columns.customer}</TableHead>
              <TableHead>{copy.overrides.columns.mark}</TableHead>
              <TableHead>{copy.overrides.columns.reason}</TableHead>
              <TableHead>{copy.overrides.columns.history}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {overrides.data.map((row) => (
              <TableRow key={row.customerId}>
                <TableCell>
                  <div dir="auto">{row.fullName}</div>
                  <div dir="ltr" className="text-xs tabular-nums text-muted-foreground">{row.phone}</div>
                </TableCell>
                <TableCell>
                  <Badge variant={row.override === 'blocked' ? 'destructive' : 'outline'}>{copy.overrides.marks[row.override]}</Badge>
                </TableCell>
                <TableCell dir="auto">{row.reason ?? '—'}</TableCell>
                <TableCell>{fill(copy.overrides.history, { delivered: row.deliveredOrders, refused: row.refusedOrders })}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
    </div>
  );
};

const RulesTab = ({ canManage }: { canManage: boolean }): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.risk;
  const rules = useQuery({ queryKey: riskKeys.rules, queryFn: riskApi.rules });
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-2xl text-sm text-muted-foreground">{fill(copy.rules.lead, { medium: RISK_LEVEL_THRESHOLDS.medium, high: RISK_LEVEL_THRESHOLDS.high })}</p>
      {rules.isPending ? <Skeleton className="h-96 w-full" /> : null}
      {rules.error ? <QueryError error={rules.error} onRetry={() => void rules.refetch()} /> : null}
      <div className="grid gap-4 lg:grid-cols-2">
        {rules.data?.map((rule) => <RuleCard key={`${rule.key}-${rule.version}`} rule={rule} canManage={canManage} />)}
      </div>
    </div>
  );
};

const RuleCard = ({ rule, canManage }: { rule: RiskRuleView; canManage: boolean }): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.risk;
  const [draft, setDraft] = useState<RuleDraft>(() => ruleDraftOf(rule));
  const problems = ruleProblems(draft);
  const request = ruleRequestOf(rule, draft);
  const save = useRiskMutation(() => riskApi.updateRule(rule.key, request ?? {}), copy.saved);
  const valid = !problems.weight && problems.params.length === 0;
  const paramLabels = copy.rules.params as Readonly<Record<string, string>>;

  return (
    <Card className={draft.isActive ? '' : 'opacity-70'}>
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2">
          <span>{t.admin.orders.riskRules[rule.key]}</span>
          <Switch checked={draft.isActive} disabled={!canManage} aria-label={copy.rules.active} onCheckedChange={(isActive) => setDraft((current) => ({ ...current, isActive }))} />
        </CardTitle>
        <CardDescription>{fill(copy.rules.version, { version: rule.version })}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor={`rule-${rule.key}-weight`}>{copy.rules.weight}</FieldLabel>
            <Input id={`rule-${rule.key}-weight`} dir="ltr" inputMode="numeric" disabled={!canManage} value={draft.weight} aria-invalid={problems.weight} onChange={(event) => setDraft((current) => ({ ...current, weight: event.target.value.trim() }))} />
            <FieldDescription>{fill(copy.rules.defaultHint, { value: rule.defaultWeight })}</FieldDescription>
            {problems.weight ? <FieldError>{fill(copy.problems.weight, { max: RISK_RULE_MAX_WEIGHT })}</FieldError> : null}
          </Field>
          {Object.keys(rule.params).map((name) => (
            <Field key={name}>
              <FieldLabel htmlFor={`rule-${rule.key}-${name}`}>{paramLabels[name] ?? name}</FieldLabel>
              <Input
                id={`rule-${rule.key}-${name}`}
                dir="ltr"
                inputMode="decimal"
                disabled={!canManage}
                value={draft.params[name] ?? ''}
                aria-invalid={problems.params.includes(name)}
                onChange={(event) => setDraft((current) => ({ ...current, params: { ...current.params, [name]: event.target.value.trim() } }))}
              />
              <FieldDescription>{fill(copy.rules.defaultHint, { value: rule.defaultParams[name] ?? '—' })}</FieldDescription>
              {problems.params.includes(name) ? <FieldError>{copy.problems.param}</FieldError> : null}
            </Field>
          ))}
        </div>
        {canManage ? (
          <Button size="sm" className="self-start" disabled={!valid || request === null || save.isPending} onClick={() => save.mutate(undefined)}>
            {copy.save}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
};
