'use client';

import { CheckIcon, MonitorIcon, MoonIcon, SunIcon, type LucideIcon } from 'lucide-react';
import { useTheme } from 'next-themes';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useI18n } from '@/i18n/i18n-provider';
import { THEMES, type ThemeChoice } from './theme-provider';

const ICONS: Readonly<Record<ThemeChoice, LucideIcon>> = { light: SunIcon, dark: MoonIcon, system: MonitorIcon };

export const ThemeToggle = ({ align = 'end' }: { align?: 'start' | 'end' }): ReactNode => {
  const { t } = useI18n();
  const { theme, setTheme } = useTheme();
  const labels: Readonly<Record<ThemeChoice, string>> = {
    light: t.common.themeLight,
    dark: t.common.themeDark,
    system: t.common.themeSystem,
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={t.common.theme} />}>
        {/* Both icons render; CSS shows the one for the active theme, so the server HTML matches. */}
        <SunIcon className="dark:hidden" aria-hidden />
        <MoonIcon className="hidden dark:block" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="min-w-40">
        <DropdownMenuGroup>
          {THEMES.map((choice) => {
            const Icon = ICONS[choice];
            return (
              <DropdownMenuItem key={choice} onClick={() => setTheme(choice)} aria-current={theme === choice ? 'true' : undefined}>
                <Icon aria-hidden />
                <span className="flex-1">{labels[choice]}</span>
                {theme === choice ? <CheckIcon aria-hidden /> : null}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
