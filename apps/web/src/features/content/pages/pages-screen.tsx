'use client';

import type { AdminPageSummary } from '@nuvora/contracts';
import { CONTENT_LOCALES } from '@nuvora/validation';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { StatusBadge } from '@/components/feedback/status-badge';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { QueryError } from '@/features/admin/components/query-error';
import { localizePath } from '@/i18n/config';
import { formatDate } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { ContentNav } from '../content-nav';
import { usePages } from '../query';

type PagesCopy = ReturnType<typeof useI18n>['t']['admin']['content']['pages'];

/** Published, never saved (the store shows its built-in copy) or saved but not published. */
const PageStatus = ({ page, copy }: { page: AdminPageSummary; copy: PagesCopy }): ReactNode => {
  if (page.isActive) return <StatusBadge tone="success">{copy.published}</StatusBadge>;
  if (page.updatedAt === null) return <StatusBadge tone="primary">{copy.builtIn}</StatusBadge>;
  return <StatusBadge tone="neutral">{copy.unpublished}</StatusBadge>;
};

/** The six store pages, always in the same order. */
export const PagesScreen = (): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.admin.content.pages;
  const pages = usePages();

  return (
    <>
      <AdminPageHeader title={t.admin.content.title} lead={copy.lead} />
      <ContentNav />
      {pages.isPending ? <Skeleton className="h-80 w-full rounded-xl" /> : null}
      {pages.error ? <QueryError error={pages.error} onRetry={() => void pages.refetch()} /> : null}
      {pages.data ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{copy.columns.page}</TableHead>
              <TableHead>{copy.columns.status}</TableHead>
              <TableHead>{copy.columns.languages}</TableHead>
              <TableHead>{copy.columns.updated}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pages.data.map((page) => (
              <TableRow key={page.key}>
                <TableCell>
                  <Link
                    href={localizePath(locale, `/admin/content/pages/${page.key}`)}
                    className="inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline"
                  >
                    {copy.names[page.key]}
                  </Link>
                </TableCell>
                <TableCell>
                  <PageStatus page={page} copy={copy} />
                </TableCell>
                <TableCell>
                  <span className="flex flex-wrap gap-1">
                    {CONTENT_LOCALES.filter((language) => page.locales.includes(language)).map((language) => (
                      <Badge key={language} variant="outline">
                        {t.admin.content.languages[language]}
                      </Badge>
                    ))}
                    {page.locales.length === 0 ? <span className="text-sm text-muted-foreground">—</span> : null}
                  </span>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {page.updatedAt ? formatDate(locale, page.updatedAt) : t.admin.content.never}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
    </>
  );
};
