import { Logger } from '@nestjs/common';

/** Channels a customer message can use. E-mail has its own transport and dispatcher (EmailModule). */
export const NOTIFICATION_CHANNELS = ['email', 'sms', 'whatsapp'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

/** A short text message, already rendered. WhatsApp also names the provider's approved template. */
export type OutgoingTextMessage = {
  to: string;
  body: string;
  locale: string;
  /** WhatsApp only: the approved template, when the provider requires one. */
  templateName?: string | null;
};

export type SentTextMessage = { providerMessageId: string | null };

/**
 * Port to an SMS provider. No provider is chosen yet (spec §14): only the
 * development log transport exists. A provider adapter lives in
 * notifications/channels/<code>/ once its documentation is reviewed (P0/P1).
 */
export abstract class SmsTransport {
  abstract readonly name: string;
  abstract send(message: OutgoingTextMessage): Promise<SentTextMessage>;
}

/** Port to a WhatsApp Business provider (approved provider and approved templates only). */
export abstract class WhatsAppTransport {
  abstract readonly name: string;
  abstract send(message: OutgoingTextMessage): Promise<SentTextMessage>;
}

/** Development only: writes the message to the log, never to a phone. */
export class LogSmsTransport extends SmsTransport {
  readonly name = 'log';
  private readonly logger = new Logger('LogSmsTransport');

  async send(message: OutgoingTextMessage): Promise<SentTextMessage> {
    this.logger.log(`SMS to ${message.to} (${message.locale}): ${message.body}`);
    return { providerMessageId: null };
  }
}

/** Development only: writes the message to the log, never to a phone. */
export class LogWhatsAppTransport extends WhatsAppTransport {
  readonly name = 'log';
  private readonly logger = new Logger('LogWhatsAppTransport');

  async send(message: OutgoingTextMessage): Promise<SentTextMessage> {
    this.logger.log(`WhatsApp to ${message.to} (${message.locale}, template ${message.templateName ?? 'none'}): ${message.body}`);
    return { providerMessageId: null };
  }
}
