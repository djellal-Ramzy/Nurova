import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { RequirePermission } from '@/features/auth/components/require-permission';
import { defaultSections } from '@/features/content/home/default-sections';
import { SectionsScreen } from '@/features/content/home/sections-screen';
import { getDictionary } from '@/i18n/dictionaries';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.admin.content.home.title };
};

/** Homepage sections; the built-in homepage is computed here so the client never loads every dictionary. */
export default function ContentHomePage(): ReactNode {
  return (
    <RequirePermission permissions={['content.read']}>
      <SectionsScreen defaults={defaultSections({ ar: getDictionary('ar'), fr: getDictionary('fr'), en: getDictionary('en') })} />
    </RequirePermission>
  );
}
