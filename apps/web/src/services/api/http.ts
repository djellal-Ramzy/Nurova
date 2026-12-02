import { API_PREFIX, siteConfig } from '@/config/site';
import { networkError, parseApiError } from './api-error';

const NO_CONTENT = 204;

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

export type QueryValue = string | number | boolean | null | undefined;

export type RequestOptions = {
  method?: HttpMethod;
  body?: unknown;
  query?: Readonly<Record<string, QueryValue>>;
  headers?: Readonly<Record<string, string>>;
  /** Send cookies: only the cookie-authenticated auth endpoints need this. */
  withCredentials?: boolean;
  signal?: AbortSignal;
};

/** Builds `<API>/api/<path>?query`, dropping empty query values. */
export const buildApiUrl = (
  path: string,
  query: Readonly<Record<string, QueryValue>> = {},
  baseUrl: string = siteConfig.apiUrl,
): string => {
  const url = new URL(`${API_PREFIX}${path.startsWith('/') ? path : `/${path}`}`, baseUrl);
  Object.entries(query)
    .filter((entry): entry is [string, string | number | boolean] => entry[1] !== undefined && entry[1] !== null && entry[1] !== '')
    .forEach(([key, value]) => url.searchParams.set(key, String(value)));
  return url.toString();
};

const readBody = async (response: Response): Promise<unknown> => {
  if (response.status === NO_CONTENT) return undefined;
  const text = await response.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

/**
 * The single low-level transport to the NestJS API. Throws `ApiError` for
 * every non-2xx answer and for network failures.
 *
 * The caller states the response type: the API's contracts come from
 * `@nuvora/contracts`, which the API itself implements.
 */
export const httpRequest = async <TResponse>(
  path: string,
  options: RequestOptions = {},
): Promise<TResponse> => {
  const { method = 'GET', body, query, headers = {}, withCredentials = false, signal } = options;
  const hasBody = body !== undefined;

  let response: Response;
  try {
    response = await fetch(buildApiUrl(path, query), {
      method,
      headers: { Accept: 'application/json', ...(hasBody ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: hasBody ? JSON.stringify(body) : undefined,
      credentials: withCredentials ? 'include' : 'omit',
      cache: 'no-store',
      signal,
    });
  } catch (error: unknown) {
    throw networkError(error);
  }

  const payload = await readBody(response);
  if (!response.ok) throw parseApiError(response.status, payload);
  // The API owns the response contract; the generic is the caller's declaration of it.
  return payload as TResponse;
};
