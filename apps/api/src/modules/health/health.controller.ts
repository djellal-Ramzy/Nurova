import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { ApiHealthResponse } from '@nuvora/contracts';
import { HealthService } from './health.service.js';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @ApiOperation({ summary: 'Return API health status' })
  @ApiResponse({ status: 200, description: 'Healthy API response' })
  getHealth(): ApiHealthResponse {
    return this.healthService.getHealth();
  }
}
