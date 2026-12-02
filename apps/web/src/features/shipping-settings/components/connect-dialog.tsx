'use client';

import type { ConnectionMode, DeliveryMode, ShippingProviderItem } from '@nuvora/contracts';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { fill } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { shippingApi, shippingKeys } from '../api';
import { credentialsComplete, credentialsToSend, emptyCredentialDraft, fieldErrors, providerName } from '../model';
import { OptionSelect, useShippingMutation } from './shared';

const ALL_MODES: readonly DeliveryMode[] = ['home', 'stop_desk'];

type ConnectDialogProps = { provider: ShippingProviderItem | null; onClose: () => void; onConnected: (connectionId: string) => void };

export const ConnectDialog = ({ provider, onClose, onConnected }: ConnectDialogProps): ReactNode => (
  <Dialog open={provider !== null} onOpenChange={(open) => !open && onClose()}>
    <DialogContent className="sm:max-w-lg">{provider ? <ConnectForm key={provider.id} provider={provider} onClose={onClose} onConnected={onConnected} /> : null}</DialogContent>
  </Dialog>
);

const ConnectForm = ({ provider, onClose, onConnected }: { provider: ShippingProviderItem; onClose: () => void; onConnected: (connectionId: string) => void }): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.shipping;
  const [label, setLabel] = useState(() => providerName(provider, copy));
  const [mode, setMode] = useState<ConnectionMode>('manual');
  const [modes, setModes] = useState<DeliveryMode[]>([...ALL_MODES]);
  // Always empty at first: secrets are never prefilled or read back.
  const [draft, setDraft] = useState<Record<string, string>>(() => emptyCredentialDraft(provider.credentialFields));
  const mutation = useShippingMutation(shippingApi.connect, { invalidate: [shippingKeys.connections] });
  const errors = fieldErrors(mutation.error);
  const isApi = mode === 'api';
  const offeredModes = isApi && provider.apiDeliveryModes ? provider.apiDeliveryModes : ALL_MODES;
  const ready = label.trim() !== '' && modes.length > 0 && (!isApi || credentialsComplete(provider.credentialFields, draft));

  const toggleMode = (deliveryMode: DeliveryMode, checked: boolean): void =>
    setModes((current) => (checked ? [...new Set([...current, deliveryMode])] : current.filter((item) => item !== deliveryMode)));

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    try {
      const created = await mutation.mutateAsync({
        providerId: provider.id,
        label: label.trim(),
        connectionMode: mode,
        enabledModes: modes.filter((item) => offeredModes.includes(item)),
        ...(isApi ? { credentials: credentialsToSend(provider.credentialFields, draft) } : {}),
      });
      onConnected(created.id);
    } catch {
      // Shown by the mutation's error toast and the field errors; the form stays open.
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{fill(copy.connect.title, { provider: providerName(provider, copy) })}</DialogTitle>
        <DialogDescription>{copy.connect.lead}</DialogDescription>
      </DialogHeader>
      <Field>
        <FieldLabel htmlFor="connect-label">{copy.connect.label}</FieldLabel>
        <Input id="connect-label" value={label} onChange={(event) => setLabel(event.target.value)} maxLength={80} />
        <FieldDescription>{copy.connect.labelHint}</FieldDescription>
      </Field>
      {provider.connectionModes.length > 1 ? (
        <Field>
          <FieldLabel htmlFor="connect-mode">{copy.connect.mode}</FieldLabel>
          <OptionSelect id="connect-mode" value={mode} onChange={(value) => setMode(value as ConnectionMode)} items={provider.connectionModes.map((value) => ({ value, label: copy.connections.modes[value] }))} />
        </Field>
      ) : null}
      <Field>
        <FieldLabel>{copy.connect.methods}</FieldLabel>
        <div className="flex flex-wrap gap-4">
          {offeredModes.map((deliveryMode) => (
            <label key={deliveryMode} className="flex items-center gap-2 text-sm">
              <Checkbox checked={modes.includes(deliveryMode)} onCheckedChange={(checked) => toggleMode(deliveryMode, checked === true)} />
              {copy.deliveryModes[deliveryMode]}
            </label>
          ))}
        </div>
        {errors.enabledModes ? <FieldError>{errors.enabledModes}</FieldError> : null}
      </Field>
      {isApi ? (
        <fieldset className="flex flex-col gap-3 rounded-lg border p-4">
          <legend className="px-1 text-sm font-medium">{copy.connect.credentials}</legend>
          <p className="text-sm text-muted-foreground">{copy.connect.credentialsHint}</p>
          {provider.credentialFields.map((field) => (
            <Field key={field.key}>
              <FieldLabel htmlFor={`credential-${field.key}`}>{field.label}</FieldLabel>
              <Input
                id={`credential-${field.key}`}
                type={field.secret ? 'password' : 'text'}
                autoComplete="off"
                value={draft[field.key] ?? ''}
                onChange={(event) => setDraft((current) => ({ ...current, [field.key]: event.target.value }))}
                required={field.required}
              />
              {errors[field.key] ? <FieldError>{errors[field.key]}</FieldError> : null}
            </Field>
          ))}
        </fieldset>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={mutation.isPending}>
          {t.common.cancel}
        </Button>
        <Button type="submit" disabled={!ready || mutation.isPending}>
          {mutation.isPending ? <Spinner data-icon="inline-start" /> : null}
          {copy.connect.submit}
        </Button>
      </DialogFooter>
    </form>
  );
};
