import { Injectable } from '@nestjs/common';
import type { ApiHealthResponse } from '@nuvora/contracts';

@Injectable()
export class HealthService {
  getHealth(): ApiHealthResponse {
    return {
      ok: true,
      name: 'nuvora-api',
      timestamp: new Date().toISOString(),
    };
  }
}
