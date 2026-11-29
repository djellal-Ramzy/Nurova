import { Global, Module } from '@nestjs/common';
import { AdminAlertsService } from './admin-alerts.service.js';
import { LogSmsTransport, LogWhatsAppTransport, SmsTransport, WhatsAppTransport } from './channels/channel-transport.js';
import { MessageChannels } from './channels/message-channels.js';
import { NotificationSendHandler } from './notification-send.handler.js';
import { NotificationService } from './notification.service.js';

/**
 * Customer notifications on e-mail, SMS and WhatsApp behind provider
 * interfaces (spec §14). Only log transports exist for SMS and WhatsApp: no
 * provider is selected, so those channels are never switched on. Global:
 * orders emit events from their transactions.
 */
@Global()
@Module({
  providers: [
    { provide: SmsTransport, useClass: LogSmsTransport },
    { provide: WhatsAppTransport, useClass: LogWhatsAppTransport },
    MessageChannels,
    AdminAlertsService,
    NotificationService,
    NotificationSendHandler,
  ],
  exports: [NotificationService, AdminAlertsService, MessageChannels, SmsTransport, WhatsAppTransport],
})
export class NotificationsModule {}
