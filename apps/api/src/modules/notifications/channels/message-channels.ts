import { Injectable } from '@nestjs/common';
import { MESSAGE_CHANNELS, NOTIFICATION_PROVIDERS, type MessageChannel } from '../../settings/notification-providers.js';
import { SettingsService } from '../../settings/settings.service.js';

/**
 * Which text channels (SMS, WhatsApp) may carry a message right now: a
 * provider is registered for the channel (NOTIFICATION_PROVIDERS), a
 * connection is chosen and the channel is enabled in the `notifications`
 * settings. With no provider registered, nothing is ever ready, so nothing is
 * sent. Shared by notifications and phone verification.
 */
@Injectable()
export class MessageChannels {
  constructor(private readonly settings: SettingsService) {}

  async isReady(channel: MessageChannel): Promise<boolean> {
    if (NOTIFICATION_PROVIDERS[channel].length === 0) return false;
    const settings = await this.settings.get('notifications');
    return channel === 'sms' ? settings.smsEnabled && Boolean(settings.smsConnectionId) : settings.whatsappEnabled && Boolean(settings.whatsappConnectionId);
  }

  /** The first ready channel, SMS before WhatsApp; null when none is. */
  async firstReady(): Promise<MessageChannel | null> {
    const ready = await Promise.all(MESSAGE_CHANNELS.map(async (channel) => ((await this.isReady(channel)) ? channel : null)));
    return ready.find((channel) => channel !== null) ?? null;
  }
}
