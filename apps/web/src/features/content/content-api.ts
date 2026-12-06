import type { PublicHome, PublicPage } from '@nuvora/contracts';
import type { ContentLocale, PageKey } from '@nuvora/validation';
import { cacheLife } from 'next/cache';
import { API_PREFIX, siteConfig } from '@/config/site';

const contentUrl = (path: string, locale: ContentLocale): string => {
  const url = new URL(`${API_PREFIX}/content${path}`, siteConfig.apiUrl);
  url.searchParams.set('locale', locale);
  return url.toString();
};

/**
 * Reads published store content from the server, cached briefly like the
 * API's own Cache-Control. Null when the content is missing or the API cannot
 * answer: the storefront then shows its built-in dictionary copy.
 */
const readContent = async <T>(path: string, locale: ContentLocale): Promise<T | null> => {
  'use cache';
  cacheLife('minutes');
  try {
    const response = await fetch(contentUrl(path, locale), { headers: { accept: 'application/json' } });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    // The API being down must not take the storefront with it.
    return null;
  }
};

export const fetchPublicHome = (locale: ContentLocale): Promise<PublicHome | null> => readContent<PublicHome>('/home', locale);

export const fetchPublicPage = (key: PageKey, locale: ContentLocale): Promise<PublicPage | null> =>
  readContent<PublicPage>(`/pages/${encodeURIComponent(key)}/public`, locale);
