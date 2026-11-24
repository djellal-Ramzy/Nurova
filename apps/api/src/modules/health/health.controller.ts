import { Controller, Get, HttpStatus } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { ApiHealthResponse } from '@nuvora/contracts';
import { Public } from '../../common/auth/decorators.js';
import { HealthService } from './health.service.js';

@ApiTags('health')
@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @ApiOperation({ summary: 'Return API health status' })
  @ApiResponse({ status: HttpStatus.OK, description: 'Healthy API response' })
  getHealth(): ApiHealthResponse {
    return this.healthService.getHealth();
  }
}
