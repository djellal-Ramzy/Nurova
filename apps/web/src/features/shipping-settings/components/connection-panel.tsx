'use client';

import type { DeliveryMode, ShippingConnectionView, ShippingProviderItem } from '@nuvora/contracts';
import { ArrowLeftIcon } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useCurrentUser } from '@/features/auth/use-session';
import { fill, formatDateTime } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { shippingApi, shippingKeys } from '../api';
import { actionHint, connectionActions, credentialsComplete, credentialsToSend, emptyCredentialDraft, fieldErrors, providerName, type ActionState } from '../model';
import { CoverageTab } from './coverage-tab';
import { HistoryTab } from './history-tab';
import { ImportTab } from './import-tab';
import { RatesTab } from './rates-tab';
import { ActionButton, useShippingMutation } from './shared';

const ALL_MODES: readonly DeliveryMode[] = ['home', 'stop_desk'];

type PanelProps = { connection: ShippingConnectionView; provider: ShippingProviderItem | undefined; onBack: () => void };

/** One connection: what it is, what can be done with it (and why not), and its data. */
export const ConnectionPanel = ({ connection, provider, onBack }: PanelProps): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.shipping;
  const user = useCurrentUser();
  const actions = connectionActions(connection, provider, user.permissions);
  const [rotating, setRotating] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const invalidate = [shippingKeys.connections];
  const test = useShippingMutation(() => shippingApi.test(connection.id), { invalidate });
  const toggle = useShippingMutation(() => shippingApi.update(connection.id, { enabled: connection.status === 'disabled' }), { invalidate, success: copy.saved });
  const makeDefault = useShippingMutation(() => shippingApi.makeDefault(connection.id), { invalidate, success: copy.saved });
  const busy = test.isPending || toggle.isPending || makeDefault.isPending;

  const action = (key: keyof typeof actions, label: string, onClick: () => void, variant: 'outline' | 'destructive' = 'outline'): ReactNode => (
    <ActionButton state={actions[key]} hint={actionHint(actions[key], copy, connection)} label={label} onClick={onClick} variant={variant} disabled={busy} />
  );

  return (
    <div className="flex flex-col gap-6">
      <Button variant="ghost" className="self-start" onClick={onBack}>
        <ArrowLeftIcon data-icon="inline-start" className="rtl:rotate-180" />
        {copy.detail.back}
      </Button>
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            {connection.label}
            <Badge variant="outline">{copy.connections.modes[connection.connectionMode]}</Badge>
            <Badge variant={connection.status === 'connected' ? 'default' : 'secondary'}>{copy.connections.statuses[connection.status]}</Badge>
            {connection.isDefault ? <Badge variant="secondary">{copy.connections.default}</Badge> : null}
          </CardTitle>
          <CardDescription>
            {providerName(connection.provider, copy)} · {connection.lastTestedAt ? fill(copy.connections.lastTested, { date: formatDateTime(locale, connection.lastTestedAt) }) : copy.connections.neverTested}
            {connection.lastError ? <span className="block text-destructive">{connection.lastError}</span> : null}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <div className="flex flex-wrap gap-2">
            {action('test', copy.detail.test, () => test.mutate(undefined))}
            {action('toggle', connection.status === 'disabled' ? copy.detail.enable : copy.detail.disable, () => toggle.mutate(undefined))}
            {action('makeDefault', copy.detail.makeDefault, () => makeDefault.mutate(undefined))}
            {action('rotate', copy.detail.rotate, () => setRotating(true))}
            {action('disconnect', copy.detail.disconnect, () => setDisconnecting(true), 'destructive')}
          </div>
          {connection.maskedCredentials ? (
            <dl className="grid gap-1 text-sm sm:grid-cols-[12rem_1fr]">
              {Object.entries(connection.maskedCredentials).map(([key, masked]) => (
                <div key={key} className="contents">
                  <dt className="text-muted-foreground">{provider?.credentialFields.find((field) => field.key === key)?.label ?? key}</dt>
                  <dd className="font-mono" dir="ltr">
                    {masked}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
          <MethodsEditor key={connection.enabledModes.join(',')} connection={connection} provider={provider} state={actions.editMethods} />
        </CardContent>
      </Card>

      <Tabs defaultValue="coverage">
        <TabsList>
          <TabsTrigger value="coverage">{copy.detail.tabs.coverage}</TabsTrigger>
          <TabsTrigger value="rates">{copy.detail.tabs.rates}</TabsTrigger>
          <TabsTrigger value="import">{copy.detail.tabs.import}</TabsTrigger>
          <TabsTrigger value="history">{copy.detail.tabs.history}</TabsTrigger>
        </TabsList>
        <TabsContent value="coverage">
          <CoverageTab connection={connection} actions={actions} />
        </TabsContent>
        <TabsContent value="rates">
          <RatesTab connection={connection} actions={actions} />
        </TabsContent>
        <TabsContent value="import">
          <ImportTab connection={connection} state={actions.import} />
        </TabsContent>
        <TabsContent value="history">
          <HistoryTab connection={connection} />
        </TabsContent>
      </Tabs>

      <RotateDialog open={rotating} connection={connection} provider={provider} onClose={() => setRotating(false)} />
      <DisconnectDialog open={disconnecting} connection={connection} onClose={() => setDisconnecting(false)} />
    </div>
  );
};

const MethodsEditor = ({ connection, provider, state }: { connection: ShippingConnectionView; provider: ShippingProviderItem | undefined; state: ActionState }): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.shipping;
  const [modes, setModes] = useState<DeliveryMode[]>(connection.enabledModes);
  const save = useShippingMutation(() => shippingApi.update(connection.id, { enabledModes: modes }), { invalidate: [shippingKeys.connections], success: copy.saved });
  const offered = connection.connectionMode === 'api' && provider?.apiDeliveryModes ? provider.apiDeliveryModes : ALL_MODES;
  const changed = modes.toSorted().join() !== connection.enabledModes.toSorted().join();
  return (
    <Field>
      <FieldLabel>{copy.detail.methods}</FieldLabel>
      <div className="flex flex-wrap items-center gap-4">
        {offered.map((mode) => (
          <label key={mode} className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={modes.includes(mode)}
              disabled={!state.enabled}
              onCheckedChange={(checked) => setModes((current) => (checked === true ? [...new Set([...current, mode])] : current.filter((item) => item !== mode)))}
            />
            {copy.deliveryModes[mode]}
          </label>
        ))}
        {state.enabled ? (
          <Button type="button" size="sm" variant="outline" disabled={!changed || modes.length === 0 || save.isPending} onClick={() => save.mutate(undefined)}>
            {copy.detail.saveMethods}
          </Button>
        ) : null}
      </div>
    </Field>
  );
};

const RotateDialog = ({ open, connection, provider, onClose }: { open: boolean; connection: ShippingConnectionView; provider: ShippingProviderItem | undefined; onClose: () => void }): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.shipping;
  const fields = provider?.credentialFields ?? [];
  const [draft, setDraft] = useState<Record<string, string>>(() => emptyCredentialDraft(fields));
  const rotate = useShippingMutation((credentials: Record<string, string>) => shippingApi.rotate(connection.id, { credentials }), { invalidate: [shippingKeys.connections], success: copy.saved });
  const errors = fieldErrors(rotate.error);
  const close = (): void => {
    setDraft(emptyCredentialDraft(fields));
    onClose();
  };
  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    try {
      await rotate.mutateAsync(credentialsToSend(fields, draft));
      close();
    } catch {
      // Error toast and field errors; the dialog stays open.
    }
  };
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{copy.rotate.title}</DialogTitle>
            <DialogDescription>{copy.rotate.lead}</DialogDescription>
          </DialogHeader>
          {fields.map((field) => (
            <Field key={field.key}>
              <FieldLabel htmlFor={`rotate-${field.key}`}>{field.label}</FieldLabel>
              <Input
                id={`rotate-${field.key}`}
                type={field.secret ? 'password' : 'text'}
                autoComplete="off"
                value={draft[field.key] ?? ''}
                onChange={(event) => setDraft((current) => ({ ...current, [field.key]: event.target.value }))}
              />
              {errors[field.key] ? <FieldError>{errors[field.key]}</FieldError> : null}
            </Field>
          ))}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              {t.common.cancel}
            </Button>
            <Button type="submit" disabled={!credentialsComplete(fields, draft) || rotate.isPending}>
              {rotate.isPending ? <Spinner data-icon="inline-start" /> : null}
              {copy.rotate.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

const DisconnectDialog = ({ open, connection, onClose }: { open: boolean; connection: ShippingConnectionView; onClose: () => void }): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.shipping;
  const disconnect = useShippingMutation(() => shippingApi.disconnect(connection.id), { invalidate: [shippingKeys.connections], success: copy.saved });
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{fill(copy.disconnect.title, { name: connection.label })}</DialogTitle>
          <DialogDescription>{copy.disconnect.lead}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={disconnect.isPending}
            onClick={() =>
              disconnect.mutate(undefined, {
                onSuccess: onClose,
              })
            }
          >
            {disconnect.isPending ? <Spinner data-icon="inline-start" /> : null}
            {copy.disconnect.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
