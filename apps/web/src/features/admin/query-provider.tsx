'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { ApiError, HttpStatus } from '@/services/api/api-error';

const STALE_TIME_MS = 30_000;
const MAX_RETRIES = 2;

/** Client errors (4xx) are answers, not glitches: retrying cannot change them. */
const shouldRetry = (failureCount: number, error: unknown): boolean => {
  const isClientError =
    error instanceof ApiError && error.status >= HttpStatus.badRequest && !error.isNetworkError;
  return !isClientError && failureCount < MAX_RETRIES;
};

export const createAdminQueryClient = (): QueryClient =>
  new QueryClient({
    defaultOptions: {
      queries: { staleTime: STALE_TIME_MS, retry: shouldRetry },
      mutations: { retry: false },
    },
  });

/** Back-office server state. The storefront does not ship TanStack Query. */
export const AdminQueryProvider = ({ children }: { children: ReactNode }): ReactNode => {
  const [client] = useState(createAdminQueryClient);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};
