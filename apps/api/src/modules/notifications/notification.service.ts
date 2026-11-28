import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@nuvora/database';
import type { ValidatedEnvironment } from '../../config/env.config.js';
import { PrismaService } from '../../database/prisma.service.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { NOTIFICATION_PROVIDERS } from '../settings/notification-providers.js';
import { SettingsService } from '../settings/settings.service.js';
import { AdminAlertsService } from './admin-alerts.service.js';
import { SmsTransport, WhatsAppTransport, type NotificationChannel } from './channels/channel-transport.js';
import { DEFAULT_NOTIFICATION_RULES, DEFAULT_NOTIFICATION_TEMPLATES, FALLBACK_NOTIFICATION_LOCALE, NOTIFICATION_LOCALES, type NotificationLocale } from './default-templates.js';
import { fillTemplate, renderOrderEmail, type TemplateValues } from './render-template.js';

type Tx = Prisma.TransactionClient;

export const NOTIFICATION_TOPIC = 'notification.send';
const MONEY_DECIMALS = 2;
const MAX_ERROR_LENGTH = 500;

/** What to tell about which order. `occurrence` separates repeats of one event (a second failed delivery, a resend). */
export type NotificationRequest = { event: string; orderId: string; occurrence?: string };

export type ChannelOutcome = { channel: NotificationChannel; status: 'queued' | 'sent' | 'failed' | 'skipped_no_provider' | 'skipped_opt_out' | 'no_recipient' | 'no_template' | 'duplicate' };

const NOTIFICATION_ORDER = {
  customer: { select: { email: true, marketingOptIn: true } },
  customerAccount: { select: { email: true, consents: { where: { kind: 'marketing_email' }, orderBy: { createdAt: 'desc' }, take: 1, select: { granted: true } } } },
  shipments: { where: { kind: 'delivery' }, orderBy: { createdAt: 'desc' }, take: 1, select: { carrierName: true, trackingNumber: true, trackingUrl: true, provider: { select: { name: true } } } },
} satisfies Prisma.OrderInclude;

type NotificationOrder = Prisma.OrderGetPayload<{ include: typeof NOTIFICATION_ORDER }>;
type TemplateRow = { id: string; subject: string | null; body: string; category: string; providerTemplateName: string | null; locale: string };

const isLocale = (value: string): value is NotificationLocale => (NOTIFICATION_LOCALES as readonly string[]).includes(value);

/**
 * Customer notifications (spec §14). `emit` only writes an outbox message in
 * the caller's transaction; the outbox worker calls `deliver`, which, for each
 * active rule of the event, picks the template in the order's language (Arabic
 * when missing), checks consent, and records one notification_messages row per
 * channel under a dedup key, so a replayed outbox message never notifies twice.
 *
 * E-mail rows are queued for EmailDispatcherService. SMS and WhatsApp are sent
 * only when a provider is registered, connected and enabled in the
 * `notifications` settings; until then the row is stored skipped_no_provider.
 */
@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);
  private defaults: Promise<void> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    private readonly settings: SettingsService,
    private readonly sms: SmsTransport,
    private readonly whatsapp: WhatsAppTransport,
    private readonly alerts: AdminAlertsService,
    private readonly config: ConfigService<ValidatedEnvironment, true>,
  ) {}

  /** In the caller's transaction: the notification exists only if the change commits. */
  async emit(tx: Tx, request: NotificationRequest): Promise<void> {
    const occurrence = request.occurrence ?? 'once';
    await this.outbox.enqueue(tx, {
      topic: NOTIFICATION_TOPIC,
      aggregateType: 'order',
      aggregateId: request.orderId,
      payload: { orderId: request.orderId, event: request.event, occurrence },
      dedupKey: `order:${request.orderId}:notify:${request.event}:${occurrence}`,
    });
  }

  /** Sends the event again (staff "resend"): a new occurrence, so new dedup keys. */
  async resend(orderId: string, event: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => this.emit(tx, { orderId, event, occurrence: `resend:${randomUUID()}` }));
  }

  async deliver(request: NotificationRequest): Promise<ChannelOutcome[]> {
    await this.ensureDefaults();
    const order = await this.prisma.order.findUnique({ where: { id: request.orderId }, include: NOTIFICATION_ORDER });
    if (!order) return [];
    const rules = await this.prisma.notificationRule.findMany({ where: { eventKey: request.event, isActive: true }, orderBy: [{ priority: 'asc' }, { channel: 'asc' }] });
    const outcomes: ChannelOutcome[] = [];
    await rules.reduce(async (previous, rule) => {
      await previous;
      outcomes.push(await this.deliverOn(rule.channel as NotificationChannel, request, order));
    }, Promise.resolve());
    return outcomes;
  }

  /** Stores the default templates and rules that are missing (never overwrites the merchant's edits). Once per process. */
  ensureDefaults(): Promise<void> {
    this.defaults ??= this.storeDefaults();
    return this.defaults;
  }

  private async storeDefaults(): Promise<void> {
    try {
      await this.prisma.notificationTemplate.createMany({ data: [...DEFAULT_NOTIFICATION_TEMPLATES], skipDuplicates: true });
      await this.prisma.notificationRule.createMany({ data: [...DEFAULT_NOTIFICATION_RULES], skipDuplicates: true });
    } catch (error: unknown) {
      // Not remembered: the next delivery tries again.
      this.defaults = null;
      throw error;
    }
  }

  private async deliverOn(channel: NotificationChannel, request: NotificationRequest, order: NotificationOrder): Promise<ChannelOutcome> {
    const template = await this.templateFor(request.event, channel, order.locale);
    if (!template) return { channel, status: 'no_template' };
    const recipient = channel === 'email' ? (order.customerAccount?.email ?? order.customer.email) : order.shippingPhoneE164;
    if (!recipient) return { channel, status: 'no_recipient' };

    const locale = isLocale(template.locale) ? template.locale : FALLBACK_NOTIFICATION_LOCALE;
    const values = this.valuesFor(order, locale);
    const base = {
      dedupKey: `${request.event}:${order.id}:${request.occurrence ?? 'once'}:${channel}`,
      eventKey: request.event,
      channel,
      category: template.category,
      templateId: template.id,
      customerId: order.customerId,
      orderId: order.id,
      recipient,
      locale,
      scheduledAt: new Date(),
    };

    if (template.category === 'marketing' && !this.hasMarketingConsent(order)) {
      return this.record(channel, { ...base, renderedBody: '', status: 'skipped_opt_out' });
    }
    if (channel === 'email') {
      const rendered = renderOrderEmail(locale, template.subject ?? '{{order_number}}', template.body, values);
      return this.record(channel, { ...base, renderedSubject: rendered.subject, renderedBody: JSON.stringify({ html: rendered.html, text: rendered.text }), status: 'queued' });
    }
    const body = fillTemplate(template.body, values);
    if (!(await this.providerReady(channel))) return this.record(channel, { ...base, renderedBody: body, status: 'skipped_no_provider' });
    const created = await this.record(channel, { ...base, renderedBody: body, status: 'sending' });
    if (created.status === 'duplicate') return created;
    return this.sendText(channel, base.dedupKey, { to: recipient, body, locale, templateName: template.providerTemplateName });
  }

  /** The template in the order's language, else Arabic. */
  private async templateFor(event: string, channel: NotificationChannel, orderLocale: string): Promise<TemplateRow | null> {
    const select = { id: true, subject: true, body: true, category: true, providerTemplateName: true, locale: true };
    const locales = [...new Set([orderLocale, FALLBACK_NOTIFICATION_LOCALE])];
    const rows = await this.prisma.notificationTemplate.findMany({ where: { eventKey: event, channel, isActive: true, locale: { in: locales } }, select });
    return locales.map((locale) => rows.find((row) => row.locale === locale)).find((row) => row !== undefined) ?? null;
  }

  private valuesFor(order: NotificationOrder, locale: NotificationLocale): TemplateValues {
    const [shipment] = order.shipments;
    const web = this.config.get('PUBLIC_WEB_URL', { infer: true });
    return {
      order_number: order.orderNumber,
      total: `${order.total.toFixed(MONEY_DECIMALS)} DZD`,
      customer_name: order.shippingFullName.split(' ')[0] ?? '',
      order_url: `${web}/${locale}/orders/${encodeURIComponent(order.orderNumber)}`,
      carrier: shipment ? (shipment.carrierName ?? shipment.provider.name) : '',
      tracking_number: shipment?.trackingNumber ?? '',
      tracking_url: shipment?.trackingUrl ?? '',
    };
  }

  /** A signed-in customer's latest e-mail consent decides; a guest's opt-in from checkout otherwise. */
  private hasMarketingConsent(order: NotificationOrder): boolean {
    const [latest] = order.customerAccount?.consents ?? [];
    return latest ? latest.granted : order.customer.marketingOptIn;
  }

  /** A channel sends only when a provider is registered for it, a connection is chosen and the channel is enabled. */
  private async providerReady(channel: Exclude<NotificationChannel, 'email'>): Promise<boolean> {
    if (NOTIFICATION_PROVIDERS[channel].length === 0) return false;
    const settings = await this.settings.get('notifications');
    return channel === 'sms' ? settings.smsEnabled && Boolean(settings.smsConnectionId) : settings.whatsappEnabled && Boolean(settings.whatsappConnectionId);
  }

  private async record(channel: NotificationChannel, data: Prisma.NotificationMessageUncheckedCreateInput): Promise<ChannelOutcome> {
    const { count } = await this.prisma.notificationMessage.createMany({ data: [data], skipDuplicates: true });
    return { channel, status: count === 1 ? (data.status as ChannelOutcome['status']) : 'duplicate' };
  }

  private async sendText(channel: 'sms' | 'whatsapp', dedupKey: string, message: { to: string; body: string; locale: string; templateName: string | null }): Promise<ChannelOutcome> {
    const transport = channel === 'sms' ? this.sms : this.whatsapp;
    try {
      const { providerMessageId } = await transport.send(message);
      await this.prisma.notificationMessage.update({ where: { dedupKey }, data: { status: 'sent', sentAt: new Date(), provider: transport.name, providerMessageId, attemptCount: { increment: 1 } } });
      return { channel, status: 'sent' };
    } catch (error: unknown) {
      const lastError = (error instanceof Error ? error.message : String(error)).slice(0, MAX_ERROR_LENGTH);
      this.logger.error(`${channel} notification ${dedupKey} failed: ${lastError}`);
      await this.prisma.notificationMessage.update({ where: { dedupKey }, data: { status: 'failed', provider: transport.name, lastError, attemptCount: { increment: 1 } } });
      await this.alerts.raise({ type: 'notification_failure', severity: 'warning', title: `${channel.toUpperCase()} not delivered`, body: lastError, entityType: 'notification_message', entityId: dedupKey });
      return { channel, status: 'failed' };
    }
  }
}
