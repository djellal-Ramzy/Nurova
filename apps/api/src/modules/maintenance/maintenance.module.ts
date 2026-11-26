import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module.js';
import { MaintenanceService } from './maintenance.service.js';

@Module({
  imports: [MediaModule],
  providers: [MaintenanceService],
  exports: [MaintenanceService],
})
export class MaintenanceModule {}
