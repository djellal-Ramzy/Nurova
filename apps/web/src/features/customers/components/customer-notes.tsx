'use client';

import { CUSTOMER_NOTE_MAX_LENGTH, type CustomerNoteView } from '@nuvora/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { fill, formatDateTime } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { customersApi, customersKeys } from '../api';

type CustomerNotesProps = { customerId: string; notes: readonly CustomerNoteView[]; canWrite: boolean };

/** Staff notes, newest first; staff with customers.write can add one (audited by the API). */
export const CustomerNotes = ({ customerId, notes, canWrite }: CustomerNotesProps): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.customers.detail;
  const queryClient = useQueryClient();
  const [body, setBody] = useState('');
  const add = useMutation({
    mutationFn: () => customersApi.addNote(customerId, body.trim()),
    onSuccess: async () => {
      setBody('');
      toast.success(copy.noteAdded);
      await queryClient.invalidateQueries({ queryKey: customersKeys.detail(customerId) });
    },
    onError: (error) => toast.error(errorMessage(error, { ...t.errors, ...t.admin.customers.errors })),
  });

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (body.trim()) add.mutate();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.notes}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {canWrite ? (
          <form onSubmit={submit} className="flex flex-col items-end gap-2">
            <Textarea value={body} onChange={(event) => setBody(event.target.value)} placeholder={copy.notePlaceholder} aria-label={copy.notes} maxLength={CUSTOMER_NOTE_MAX_LENGTH} rows={3} />
            <Button type="submit" size="sm" disabled={add.isPending || !body.trim()}>
              {copy.addNote}
            </Button>
          </form>
        ) : null}
        {notes.length === 0 ? <p className="text-sm text-muted-foreground">{copy.noNotes}</p> : null}
        <ul className="flex flex-col divide-y">
          {notes.map((note) => (
            <li key={note.id} className="flex flex-col gap-1 py-3 first:pt-0">
              <p className="text-sm whitespace-pre-line">{note.body}</p>
              <p className="text-xs text-muted-foreground">{fill(copy.noteBy, { name: note.authorName ?? '—', date: formatDateTime(locale, note.createdAt) })}</p>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
};
