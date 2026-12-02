import type { ReactNode } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';

type CustomerAuthShellProps = { title: string; lead?: string; children: ReactNode; footer?: ReactNode };

/** Narrow, centred column used by every storefront account page (sign-in, sign-up, links). */
export const CustomerAuthShell = ({ title, lead, children, footer }: CustomerAuthShellProps): ReactNode => (
  <div className="mx-auto flex w-full max-w-md flex-col px-4 py-12 sm:py-16">
    <h1 className="type-h1">{title}</h1>
    {lead ? <p className="mt-2 text-sm text-muted-foreground">{lead}</p> : null}
    <div className="mt-8">{children}</div>
    {footer ? <div className="mt-6 text-sm text-muted-foreground">{footer}</div> : null}
  </div>
);

/** An error (assertive) or a neutral notice above a form. */
export const FormMessage = ({ tone, children }: { tone: 'error' | 'info'; children: ReactNode }): ReactNode => (
  <Alert variant={tone === 'error' ? 'destructive' : 'default'} aria-live={tone === 'error' ? 'assertive' : 'polite'}>
    <AlertDescription>{children}</AlertDescription>
  </Alert>
);
