export const MESSAGE_CHANNELS = ['sms', 'whatsapp'] as const;
export type MessageChannel = (typeof MESSAGE_CHANNELS)[number];

/**
 * Provider codes that can carry customer messages, per channel. Empty: no SMS
 * or WhatsApp provider has been selected, reviewed and implemented, so
 * neither channel can be switched on and nothing is sent. NotificationService
 * reads the same list: an SMS or WhatsApp message is stored
 * skipped_no_provider until its channel has a provider here (task P1).
 */
export const NOTIFICATION_PROVIDERS: Readonly<Record<MessageChannel, readonly string[]>> = {
  sms: [],
  whatsapp: [],
};
