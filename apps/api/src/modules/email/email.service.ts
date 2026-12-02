import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import type { AccountNotice, EmailKind, LinkEmail, SecurityNotice } from './templates/messages.js';
import { renderEmail, resolveEmailLocale, type EmailParams } from './templates/render.js';

export type Recipient = { email: string; locale: string };

/** Security mail (links, notices) vs ordinary account mail; marketing comes later. */
type EmailCategory = 'security' | 'transactional';

export const EMAIL_CHANNEL = 'email';
export const EMAIL_EVENT_PREFIX = 'email.';

/**
 * What the store tells whom. Every method only queues one outbox row
 * (notification_messages); EmailDispatcherService delivers it. So a provider
 * outage never fails a sign-up or a reset request: the mail waits and is
 * retried.
 *
 * The row keeps the message parameters (the link) in rendered_body until the
 * message is sent, then blanks them: rendering happens at send time.
 */
@Injectable()
export class EmailService {
  constructor(private readonly prisma: PrismaService) {}

  async sendVerification(to: Recipient, link: string): Promise<void> {
    await this.enqueue(to, 'verify_email', 'security', { link });
  }

  async sendEmailChange(to: Recipient, link: string): Promise<void> {
    await this.enqueue(to, 'change_email', 'security', { link });
  }

  async sendPasswordReset(to: Recipient, link: string): Promise<void> {
    await this.enqueue(to, 'reset_password', 'security', { link });
  }

  async sendSecurityNotice(to: Recipient, notice: SecurityNotice): Promise<void> {
    await this.enqueue(to, notice, 'security', {});
  }

  async sendAccountNotice(to: Recipient, notice: AccountNotice): Promise<void> {
    await this.enqueue(to, notice, 'transactional', {});
  }

  private async enqueue(
    to: Recipient,
    kind: EmailKind | LinkEmail,
    category: EmailCategory,
    params: EmailParams,
  ): Promise<void> {
    const locale = resolveEmailLocale(to.locale);
    await this.prisma.notificationMessage.create({
      data: {
        eventKey: `${EMAIL_EVENT_PREFIX}${kind}`,
        channel: EMAIL_CHANNEL,
        category,
        recipient: to.email,
        locale,
        renderedSubject: renderEmail(kind, locale, params).subject,
        renderedBody: JSON.stringify(params),
        // Explicit, at millisecond precision: a default generated with
        // microseconds is rounded *up* by timestamp(3), which can put a fresh
        // message a fraction of a millisecond in the future (not yet due).
        scheduledAt: new Date(),
      },
    });
  }
}
