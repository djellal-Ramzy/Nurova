import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ValidatedEnvironment } from '../../config/env.config.js';
import { PrismaService } from '../../database/prisma.service.js';
import { EmailDeliveryError, EmailTransport } from './email-transport.js';
import { EMAIL_CHANNEL, EMAIL_EVENT_PREFIX } from './email.service.js';
import { ACCOUNT_NOTICES, LINK_EMAILS, SECURITY_NOTICES, type EmailKind } from './templates/messages.js';
import { renderEmail, type EmailParams } from './templates/render.js';

export type DispatchResult = { sent: number; retried: number; dead: number };

const MS_PER_SECOND = 1_000;
const MS_PER_MINUTE = 60_000;
const ONE_MINUTE = 1;
const FIVE_MINUTES = 5;
const QUARTER_HOUR = 15;
const ONE_HOUR = 60;
/** Wait before attempt 2, 3, 4 and 5; the 5th failure is final. */
const BACKOFF_MINUTES = [ONE_MINUTE, FIVE_MINUTES, QUARTER_HOUR, ONE_HOUR] as const;
export const MAX_EMAIL_ATTEMPTS = BACKOFF_MINUTES.length + 1;
const BATCH_SIZE = 50;
/** A row left "sending" this long belongs to a crashed instance: claim it again. */
const STALE_SENDING_MINUTES = 10;
const MAX_ERROR_LENGTH = 500;

const EMAIL_KINDS: ReadonlySet<string> = new Set<EmailKind>([...LINK_EMAILS, ...SECURITY_NOTICES, ...ACCOUNT_NOTICES]);
const isEmailKind = (value: string): value is EmailKind => EMAIL_KINDS.has(value);

type ClaimedRow = {
  id: string;
  eventKey: string;
  recipient: string;
  locale: string;
  renderedBody: string;
  attemptCount: number;
  scheduledAt: Date;
};

/** UPDATE … RETURNING has no order: deliver by schedule, so a newer link never arrives before an older one. */
const bySchedule = (a: ClaimedRow, b: ClaimedRow): number => a.scheduledAt.getTime() - b.scheduledAt.getTime() || a.id.localeCompare(b.id);

type Outcome = keyof DispatchResult;


const paramsOf = (body: string): EmailParams => {
  const parsed: unknown = JSON.parse(body || '{}');
  if (typeof parsed !== 'object' || parsed === null) return {};
  return 'link' in parsed && typeof parsed.link === 'string' ? { link: parsed.link } : {};
};

/**
 * Raw SQL with JS dates is correct because the database runs in UTC
 * (migration 0007).
 *
 * Delivers the e-mail outbox. Rows are claimed with FOR UPDATE SKIP LOCKED,
 * so several API instances can run it at once without sending twice.
 * Retryable failures back off (1, 5, 15, 60 min); the fifth failure, or any
 * non-retryable one, marks the row dead. A sent or dead row keeps no link.
 */
@Injectable()
export class EmailDispatcherService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(EmailDispatcherService.name);
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly transport: EmailTransport,
    private readonly config: ConfigService<ValidatedEnvironment, true>,
  ) {}

  onApplicationBootstrap(): void {
    const seconds = this.config.get('EMAIL_DISPATCH_INTERVAL_SECONDS', { infer: true });
    if (!seconds) return;
    this.timer = setInterval(() => void this.runScheduled(), seconds * MS_PER_SECOND);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  async dispatchDue(now: Date): Promise<DispatchResult> {
    const rows = (await this.claim(now)).toSorted(bySchedule);
    const outcomes = await rows.reduce<Promise<Outcome[]>>(async (previous, row) => {
      const done = await previous;
      return [...done, await this.deliver(row, now)];
    }, Promise.resolve([]));
    return {
      sent: outcomes.filter((outcome) => outcome === 'sent').length,
      retried: outcomes.filter((outcome) => outcome === 'retried').length,
      dead: outcomes.filter((outcome) => outcome === 'dead').length,
    };
  }

  private async claim(now: Date): Promise<ClaimedRow[]> {
    const staleBefore = new Date(now.getTime() - STALE_SENDING_MINUTES * MS_PER_MINUTE);
    return this.prisma.$queryRaw<ClaimedRow[]>`
      UPDATE notification_messages
         SET status = 'sending', attempt_count = attempt_count + 1, updated_at = ${now}
       WHERE id IN (
             SELECT id FROM notification_messages
              WHERE channel = ${EMAIL_CHANNEL}
                AND ((status = 'queued' AND coalesce(next_attempt_at, scheduled_at) <= ${now})
                  OR (status = 'sending' AND updated_at < ${staleBefore}))
              ORDER BY scheduled_at
              LIMIT ${BATCH_SIZE}
                FOR UPDATE SKIP LOCKED)
      RETURNING id, event_key AS "eventKey", recipient, locale,
                rendered_body AS "renderedBody", attempt_count AS "attemptCount",
                scheduled_at AS "scheduledAt"`;
  }

  private async deliver(row: ClaimedRow, now: Date): Promise<Outcome> {
    const kind = row.eventKey.slice(EMAIL_EVENT_PREFIX.length);
    if (!isEmailKind(kind)) return this.markDead(row.id, `Unknown e-mail kind "${kind}"`);
    try {
      const rendered = renderEmail(kind, row.locale, paramsOf(row.renderedBody));
      const { providerMessageId } = await this.transport.send({ to: row.recipient, ...rendered, tags: [kind] });
      await this.prisma.notificationMessage.update({
        where: { id: row.id },
        data: { status: 'sent', sentAt: now, providerMessageId, provider: this.transport.name, renderedBody: '', lastError: null },
      });
      return 'sent';
    } catch (error: unknown) {
      return this.handleFailure(row, error, now);
    }
  }

  private async handleFailure(row: ClaimedRow, error: unknown, now: Date): Promise<Outcome> {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, MAX_ERROR_LENGTH);
    const retryable = !(error instanceof EmailDeliveryError) || error.retryable;
    const backoff = BACKOFF_MINUTES[row.attemptCount - 1];
    if (!retryable || backoff === undefined) return this.markDead(row.id, message);
    await this.prisma.notificationMessage.update({
      where: { id: row.id },
      data: { status: 'queued', nextAttemptAt: new Date(now.getTime() + backoff * MS_PER_MINUTE), lastError: message },
    });
    return 'retried';
  }

  private async markDead(id: string, message: string): Promise<Outcome> {
    this.logger.error(`E-mail ${id} given up: ${message}`);
    await this.prisma.notificationMessage.update({
      where: { id },
      data: { status: 'dead', renderedBody: '', lastError: message },
    });
    return 'dead';
  }

  /** Never overlaps itself within one instance; other instances are kept apart by SKIP LOCKED. */
  private async runScheduled(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const result = await this.dispatchDue(new Date());
      if (result.sent || result.dead) this.logger.log(`E-mails sent ${result.sent}, retried ${result.retried}, dead ${result.dead}`);
    } catch (error: unknown) {
      this.logger.error('E-mail dispatch failed', error instanceof Error ? error.stack : String(error));
    } finally {
      this.running = false;
    }
  }
}
