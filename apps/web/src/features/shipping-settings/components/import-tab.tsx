'use client';

import type { ShippingConnectionView, ShippingImportKind, ShippingImportResult } from '@nuvora/contracts';
import { DownloadIcon } from 'lucide-react';
import { useState, type ChangeEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { useI18n } from '@/i18n/i18n-provider';
import { shippingApi, shippingKeys } from '../api';
import { importProblems, importSummary, shippingError, type ActionState } from '../model';
import { OptionSelect, useShippingMutation } from './shared';

const KINDS: readonly ShippingImportKind[] = ['coverage', 'rates'];
/** Same cap as the API: a coverage file of every Algerian commune is about 30 kB. */
const MAX_CONTENT_LENGTH = 90_000;

type LoadedFile = { name: string; content: string };

export const ImportTab = ({ connection, state }: { connection: ShippingConnectionView; state: ActionState }): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.shipping;
  const [kind, setKind] = useState<ShippingImportKind>('coverage');
  const [file, setFile] = useState<LoadedFile | null>(null);
  const [result, setResult] = useState<ShippingImportResult | null>(null);
  const refresh = [shippingKeys.syncRuns(connection.id), shippingKeys.rates(connection.id), ['shipping', 'mappings', connection.id] as const];
  const send = useShippingMutation((dryRun: boolean) => shippingApi.importFile(connection.id, { kind, fileName: file?.name ?? '', content: file?.content ?? '', dryRun }), { invalidate: refresh });
  // Import only what was just checked, unchanged: a valid dry run of this very file and kind.
  const checkedClean = result !== null && result.dryRun && result.errors.length === 0 && result.kind === kind;

  const load = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const chosen = event.target.files?.[0];
    setResult(null);
    if (!chosen) return setFile(null);
    const content = await chosen.text();
    if (content.length > MAX_CONTENT_LENGTH) {
      toast.error(t.errors.validation);
      return setFile(null);
    }
    setFile({ name: chosen.name, content });
  };

  const run = async (dryRun: boolean): Promise<void> => {
    try {
      setResult(await send.mutateAsync(dryRun));
    } catch {
      // Error toast from the mutation.
    }
  };

  const downloadTemplate = async (): Promise<void> => {
    try {
      const text = await shippingApi.template(kind);
      const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `nuvora-${kind}-template.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast.error(shippingError(error, t));
    }
  };

  const problems = result ? importProblems(result, copy) : [];

  return (
    <Card>
      <CardHeader>
        <CardDescription className="max-w-2xl">{copy.import.lead}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-[14rem_1fr_auto] sm:items-end">
          <Field>
            <FieldLabel htmlFor="import-kind">{copy.import.kind}</FieldLabel>
            <OptionSelect
              id="import-kind"
              value={kind}
              items={KINDS.map((value) => ({ value, label: copy.import.kinds[value] }))}
              onChange={(value) => {
                setKind(value as ShippingImportKind);
                setResult(null);
              }}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="import-file">{copy.import.file}</FieldLabel>
            <Input id="import-file" type="file" accept=".csv,text/csv" onChange={(event) => void load(event)} disabled={!state.enabled} />
          </Field>
          <Button type="button" variant="ghost" onClick={() => void downloadTemplate()}>
            <DownloadIcon data-icon="inline-start" />
            {copy.import.template}
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={!file || !state.enabled || send.isPending} onClick={() => void run(true)}>
            {send.isPending ? <Spinner data-icon="inline-start" /> : null}
            {copy.import.check}
          </Button>
          <Button type="button" disabled={!checkedClean || !state.enabled || send.isPending} onClick={() => void run(false)}>
            {copy.import.apply}
          </Button>
        </div>
        {result ? (
          <Alert variant={result.errors.length > 0 ? 'destructive' : 'default'}>
            <AlertDescription>
              <p>{importSummary(result, copy)}</p>
              {problems.length > 0 ? (
                <ul className="mt-2 list-disc ps-5 text-sm">
                  {problems.map((problem) => (
                    <li key={problem} dir="auto">
                      {problem}
                    </li>
                  ))}
                </ul>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
    </Card>
  );
};
