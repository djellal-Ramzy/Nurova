import type { ApiHealthResponse } from '@nuvora/contracts';
import { httpRequest } from '@/services/api/http';

/** Public GET /api/health. */
export const systemApi = {
  health: (): Promise<ApiHealthResponse> => httpRequest('/health'),
};

export const systemKeys = {
  health: ['system', 'health'] as const,
};
