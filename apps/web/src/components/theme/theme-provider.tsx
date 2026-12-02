'use client';

import { ThemeProvider as NextThemesProvider } from 'next-themes';
import type { ReactNode } from 'react';

export const THEMES = ['light', 'dark', 'system'] as const;
export type ThemeChoice = (typeof THEMES)[number];

/**
 * Light, dark or the operating system's choice. The class lands on <html>
 * before first paint (next-themes' inline script), so there is no flash; the
 * choice is kept in localStorage, a per-device preference.
 */
export const ThemeProvider = ({ children }: { children: ReactNode }): ReactNode => (
  <NextThemesProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
    {children}
  </NextThemesProvider>
);
