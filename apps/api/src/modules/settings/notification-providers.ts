export const MESSAGE_CHANNELS = ['sms', 'whatsapp'] as const;
export type MessageChannel = (typeof MESSAGE_CHANNELS)[number];

/**
 * Provider codes that can carry customer messages, per channel. Empty: no SMS
 * or WhatsApp provider has been selected, reviewed and implemented, so
 * neither channel can be switched on and nothing is sent. Task C4 replaces
 * this list with the notification provider registry.
 */
export const NOTIFICATION_PROVIDERS: Readonly<Record<MessageChannel, readonly string[]>> = {
  sms: [],
  whatsapp: [],
};
