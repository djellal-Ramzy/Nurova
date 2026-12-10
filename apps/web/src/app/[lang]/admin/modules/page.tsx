import {
  CheckCircle2Icon,
  FileTextIcon,
  FolderTreeIcon,
  PackageIcon,
  ShieldCheckIcon,
  SlidersHorizontalIcon,
  TicketPercentIcon,
  UserRoundIcon,
  UsersIcon,
  type LucideIcon,
} from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { StatusBadge } from '@/components/feedback/status-badge';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  LIVE_ADMIN_MODULES,
  PLANNED_ADMIN_MODULES,
  PLANNED_MODULE_AREAS,
  PLANNED_MODULE_KEYS,
} from '@/config/capabilities';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { MODULE_ICONS } from '@/features/admin/navigation';
import { localizePath } from '@/i18n/config';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.admin.modules.title };
};

const LIVE_ICONS: Readonly<Record<(typeof LIVE_ADMIN_MODULES)[number], LucideIcon>> = {
  users: UsersIcon,
  roles: ShieldCheckIcon,
  account: UserRoundIcon,
  products: PackageIcon,
  categories: FolderTreeIcon,
  attributes: SlidersHorizontalIcon,
  content: FileTextIcon,
  discounts: TicketPercentIcon,
};

const LIVE_PATHS: Readonly<Record<(typeof LIVE_ADMIN_MODULES)[number], string>> = {
  users: '/admin/users',
  roles: '/admin/roles',
  account: '/admin/account',
  products: '/admin/products',
  categories: '/admin/categories',
  attributes: '/admin/attributes',
  content: '/admin/content',
  discounts: '/admin/discounts',
};

export default async function ModulesPage(props: LocaleParams): Promise<ReactNode> {
  const { locale, t } = await resolveI18n(props);
  const copy = t.admin.modules;

  return (
    <>
      <AdminPageHeader title={copy.title} lead={copy.lead} />

      <Card className="mb-8">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CheckCircle2Icon aria-hidden className="size-4 text-success" />
            {copy.liveTitle}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-3 sm:grid-cols-3">
            {LIVE_ADMIN_MODULES.map((key) => {
              const Icon = LIVE_ICONS[key];
              return (
                <li key={key}>
                  <Link
                    href={localizePath(locale, LIVE_PATHS[key])}
                    className="flex items-center gap-3 rounded-lg border px-4 py-3 transition-colors hover:bg-muted/60"
                  >
                    <Icon aria-hidden className="size-4 text-primary" />
                    <span className="flex-1 text-sm font-medium">{copy.liveItems[key]}</span>
                    <StatusBadge tone="success">{copy.live}</StatusBadge>
                  </Link>
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>

      <div className="flex flex-col gap-8">
        {PLANNED_MODULE_AREAS.map((area) => (
          <section key={area} aria-labelledby={`area-${area}`}>
            <h2 id={`area-${area}`} className="mb-3 text-sm font-semibold text-muted-foreground">
              {copy.areas[area]}
            </h2>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {PLANNED_MODULE_KEYS.filter((key) => PLANNED_ADMIN_MODULES[key].area === area).map((key) => {
                const Icon = MODULE_ICONS[key];
                return (
                  <li key={key}>
                    <Link
                      href={localizePath(locale, `/admin/modules/${key}`)}
                      className="flex h-full gap-3 rounded-lg border border-dashed bg-card px-4 py-3 transition-colors hover:bg-muted/60"
                    >
                      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium">{copy.items[key].name}</span>
                          <Badge variant="outline" className="text-muted-foreground">
                            {copy.planned}
                          </Badge>
                        </span>
                        <span className="text-xs text-muted-foreground">{copy.items[key].summary}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
