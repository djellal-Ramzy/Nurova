import type { ReactNode } from 'react';

type AdminPageHeaderProps = { title: string; lead?: string; actions?: ReactNode };

export const AdminPageHeader = ({ title, lead, actions }: AdminPageHeaderProps): ReactNode => (
  <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
    <div className="min-w-0">
      <h1 className="type-h1">{title}</h1>
      {lead ? <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{lead}</p> : null}
    </div>
    {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
  </div>
);
