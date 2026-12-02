'use client';

import { CheckIcon, LanguagesIcon } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  LOCALE_COOKIE,
  LOCALE_DEFINITIONS,
  LOCALES,
  switchLocalePath,
  type Locale,
} from '@/i18n/config';
import { useI18n } from '@/i18n/i18n-provider';

const ONE_YEAR_IN_SECONDS = 31_536_000;

const rememberLocale = (locale: Locale): void => {
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=${ONE_YEAR_IN_SECONDS}; samesite=lax`;
};

type LanguageSwitcherProps = {
  variant?: 'ghost' | 'outline';
  align?: 'start' | 'end';
};

/** Swaps the locale segment of the current URL and remembers the choice for the next visit. */
export const LanguageSwitcher = ({ variant = 'ghost', align = 'end' }: LanguageSwitcherProps): ReactNode => {
  const { locale, t } = useI18n();
  const pathname = usePathname();
  const router = useRouter();

  const choose = (target: Locale): void => {
    rememberLocale(target);
    router.push(switchLocalePath(pathname, target));
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant={variant} size="sm" aria-label={t.common.language} />}
      >
        <LanguagesIcon data-icon="inline-start" />
        <span lang={LOCALE_DEFINITIONS[locale].intl}>{LOCALE_DEFINITIONS[locale].label}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="min-w-40">
        <DropdownMenuGroup>
          {LOCALES.map((code) => (
            <DropdownMenuItem
              key={code}
              onClick={() => choose(code)}
              lang={LOCALE_DEFINITIONS[code].intl}
              dir={LOCALE_DEFINITIONS[code].direction}
              aria-current={code === locale ? 'true' : undefined}
            >
              <span className="flex-1">{LOCALE_DEFINITIONS[code].label}</span>
              {code === locale ? <CheckIcon aria-hidden /> : null}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
