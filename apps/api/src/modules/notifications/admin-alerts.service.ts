import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';

export type AdminAlertSeverity = 'info' | 'warning' | 'critical';

export type AdminAlert = {
  /** e.g. notification_failure, delivery_api_failure (admin_notifications.type). */
  type: string;
  severity: AdminAlertSeverity;
  title: string;
  body?: string;
  entityType?: string;
  entityId?: string;
};

/**
 * Back-office alerts (admin_notifications, all admins). Raising one never
 * fails the work that noticed the problem: errors are logged and swallowed.
 */
@Injectable()
export class AdminAlertsService {
  private readonly logger = new Logger(AdminAlertsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async raise(alert: AdminAlert): Promise<void> {
    try {
      await this.prisma.adminNotification.create({
        data: { type: alert.type, severity: alert.severity, title: alert.title, body: alert.body ?? null, entityType: alert.entityType ?? null, entityId: alert.entityId ?? null },
      });
    } catch (error: unknown) {
      this.logger.error(`Admin alert "${alert.title}" not recorded`, error instanceof Error ? error.stack : String(error));
    }
  }
}
