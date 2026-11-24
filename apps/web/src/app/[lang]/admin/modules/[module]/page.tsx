import { ArrowLeftIcon, ArrowRightIcon, DatabaseIcon, KeyRoundIcon, WrenchIcon } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { StatusBadge } from '@/components/feedback/status-badge';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PLANNED_ADMIN_MODULES, PLANNED_MODULE_KEYS, isPlannedModuleKey, type PlannedModuleKey } from '@/config/capabilities';
import { MODULE_ICONS } from '@/features/admin/navigation';
import { directionOf, localizePath } from '@/i18n/config';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

type ModulePageProps = { params: Promise<{ lang: string; module: string }> };

/** Every planned module is prerendered; any other value is rejected by resolveModule (404). */
export const generateStaticParams = (): Array<{ module: PlannedModuleKey }> =>
  PLANNED_MODULE_KEYS.map((module) => ({ module }));

const resolveModule = async ({ params }: ModulePageProps): Promise<PlannedModuleKey> => {
  const { module } = await params;
  if (!isPlannedModuleKey(module)) notFound();
  return module;
};

export const generateMetadata = async (props: ModulePageProps): Promise<Metadata> => {
  const [{ t }, key] = await Promise.all([resolveI18n(props satisfies LocaleParams), resolveModule(props)]);
  return { title: t.admin.modules.items[key].name };
};

/**
 * Extension point for a module that has database tables and permissions but
 * no API yet. It states that nothing is operational and what is missing; when
 * the module's NestJS controller ships, this route is replaced by its screen.
 */
export default async function PlannedModulePage(props: ModulePageProps): Promise<ReactNode> {
  const [{ locale, t }, key] = await Promise.all([resolveI18n(props), resolveModule(props)]);
  const copy = t.admin.modules;
  const definition = PLANNED_ADMIN_MODULES[key];
  const Icon = MODULE_ICONS[key];
  const BackIcon = directionOf(locale) === 'rtl' ? ArrowRightIcon : ArrowLeftIcon;
  const models: readonly string[] = definition.models;
  const permissions: readonly string[] = definition.permissions;

  return (
    <>
      <Link
        href={localizePath(locale, '/admin/modules')}
        className={buttonVariants({ variant: 'ghost', size: 'sm', className: '-ms-2 mb-4' })}
      >
        <BackIcon data-icon="inline-start" />
        {copy.backToModules}
      </Link>

      <div className="mb-6 flex items-start gap-4">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
          <Icon aria-hidden className="size-6" />
        </span>
        <div>
          <h1 className="flex flex-wrap items-center gap-3 type-h1">
            {copy.items[key].name}
            <StatusBadge tone="neutral">{copy.planned}</StatusBadge>
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{copy.items[key].summary}</p>
        </div>
      </div>

      <p className="mb-6 max-w-3xl rounded-lg border border-dashed bg-card px-4 py-3 text-sm">{copy.detailLead}</p>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <WrenchIcon aria-hidden className="size-4 text-muted-foreground" />
              {copy.missingTitle}
            </CardTitle>
            <CardDescription>{copy.missingBody}</CardDescription>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <DatabaseIcon aria-hidden className="size-4 text-muted-foreground" />
              {copy.modelsTitle}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {models.length ? (
              <ul className="flex flex-wrap gap-1.5" dir="ltr">
                {models.map((model) => (
                  <li key={model}>
                    <code className="rounded bg-muted px-1.5 py-0.5 text-xs">{model}</code>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">{copy.modelsNone}</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <KeyRoundIcon aria-hidden className="size-4 text-muted-foreground" />
              {copy.permissionsTitle}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {permissions.length ? (
              <ul className="flex flex-wrap gap-1.5" dir="ltr">
                {permissions.map((permission) => (
                  <li key={permission}>
                    <code className="rounded bg-muted px-1.5 py-0.5 text-xs">{permission}</code>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">{copy.permissionsNone}</p>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
