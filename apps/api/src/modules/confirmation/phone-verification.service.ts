import { createHmac, hkdfSync, randomInt, timingSafeEqual } from 'node:crypto';
import { BadGatewayException, BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PHONE_CODE_LENGTH, type PhoneCodeChannel, type PhoneCodeSent, type PhoneCodeVerified } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import type { ValidatedEnvironment } from '../../config/env.config.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { SmsTransport, WhatsAppTransport } from '../notifications/channels/channel-transport.js';
import { MessageChannels } from '../notifications/channels/message-channels.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { AUTO_CONFIRMATION_TOPIC } from './auto-confirmation.service.js';
import { SettingsService } from '../settings/settings.service.js';

type Tx = Prisma.TransactionClient;

const KEY_BYTES = 32;
const KEY_INFO = 'nuvora:phone-code:v1';
/** Every PHONE_CODE_LENGTH-digit code, 000000 to 999999. */
const CODE_SPACE = 1_000_000;
const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 86_400_000;
const TRANSACTION_TIMEOUT_MS = 10_000;
const MAX_ERROR_LENGTH = 300;

/** Who asked: the customer (order page) or the system (order placement, outbox). */
export type VerificationRequester = { type: 'customer'; ipAddress: string | null } | { type: 'system' };

type ChallengeRow = { id: string; orderId: string; status: string; codeHash: string; attempts: number; expiresAt: Date };

/** What verification decided inside its transaction; turned into an answer after commit, so failed attempts are kept. */
type VerifyOutcome =
  | { kind: 'verified'; verifiedAt: Date }
  | { kind: 'wrong'; attemptsLeft: number }
  | { kind: 'locked'; justLocked: boolean }
  | { kind: 'expired' }
  | { kind: 'none' }
  | { kind: 'already_verified'; verifiedAt: Date };

type Issued = { challengeId: string; channel: PhoneCodeChannel; code: string; phone: string; locale: string; orderNumber: string; answer: PhoneCodeSent };

const unavailable = (): ConflictException =>
  new ConflictException({ message: 'Phone verification is not available for this order', code: 'phone_verification_unavailable' });
const alreadyVerified = (): ConflictException => new ConflictException({ message: 'This phone number is already verified', code: 'phone_already_verified' });
const closed = (): ConflictException => new ConflictException({ message: 'This order no longer needs a code', code: 'phone_verification_closed' });
const locked = (): HttpException =>
  new HttpException({ message: 'Too many wrong codes: we will confirm your order by phone', code: 'code_locked' }, HttpStatus.TOO_MANY_REQUESTS);
const sendLimit = (): HttpException => new HttpException({ message: 'No more codes can be sent for this order', code: 'code_send_limit' }, HttpStatus.TOO_MANY_REQUESTS);
const tooSoon = (retryAfterSeconds: number): HttpException =>
  new HttpException({ message: 'Wait a moment before asking for a new code', code: 'code_resend_too_soon', retryAfterSeconds }, HttpStatus.TOO_MANY_REQUESTS);

type Refusal = Exclude<VerifyOutcome, { kind: 'verified' | 'already_verified' }>;

/** The error each refused verification answers with. */
const VERIFY_REFUSALS: { readonly [K in Refusal['kind']]: (outcome: Extract<Refusal, { kind: K }>) => HttpException } = {
  wrong: (outcome) => new BadRequestException({ message: 'This code is not correct', code: 'invalid_code', attemptsLeft: outcome.attemptsLeft }),
  locked: () => locked(),
  expired: () => new ConflictException({ message: 'This code has expired: ask for a new one', code: 'code_expired' }),
  none: () => new ConflictException({ message: 'Ask for a code first', code: 'no_active_code' }),
};

/** The text sent with the code, in the order's language (Arabic when unknown). */
const CODE_MESSAGES: Readonly<Record<string, (code: string, orderNumber: string, minutes: number) => string>> = {
  ar: (code, orderNumber, minutes) => `NUVORA: رمز التحقق لطلبك ${orderNumber} هو ${code}. صالح لمدة ${minutes} دقيقة. لا تشاركه مع أحد.`,
  fr: (code, orderNumber, minutes) => `NUVORA : votre code de vérification pour la commande ${orderNumber} est ${code}. Valable ${minutes} min. Ne le partagez pas.`,
  en: (code, orderNumber, minutes) => `NUVORA: your verification code for order ${orderNumber} is ${code}. Valid for ${minutes} min. Do not share it.`,
};

export const codeMessage = (locale: string, code: string, orderNumber: string, minutes: number): string =>
  (CODE_MESSAGES[locale] ?? CODE_MESSAGES.ar)(code, orderNumber, minutes);

/**
 * Phone verification (spec §7.2): a one-time numeric code sent to the order's
 * phone by SMS or WhatsApp. Only an HMAC of the code is stored (key derived
 * from the access-token secret, bound to the order). A correct code records
 * orders.phone_verified_at and nothing else: it never confirms the order.
 *
 * Every limit comes from the `phone_verification` settings: code lifetime,
 * wrong attempts before the order's verification locks, delay between sends,
 * sends per order and per phone per day. Codes go out only through a ready
 * channel (MessageChannels); with none, or with the mode `off`, nothing is
 * sent. The send happens after the transaction commits.
 */
@Injectable()
export class PhoneVerificationService {
  private readonly logger = new Logger(PhoneVerificationService.name);
  private readonly key: Buffer;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly channels: MessageChannels,
    private readonly sms: SmsTransport,
    private readonly whatsapp: WhatsAppTransport,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    config: ConfigService<ValidatedEnvironment, true>,
  ) {
    this.key = Buffer.from(hkdfSync('sha256', config.get('JWT_ACCESS_SECRET', { infer: true }), Buffer.alloc(0), KEY_INFO, KEY_BYTES));
  }

  /** Sends a code (a new one replaces the previous). Refusals are 409/429 and send nothing. */
  async start(orderId: string, requester: VerificationRequester): Promise<PhoneCodeSent> {
    const settings = await this.settings.get('phone_verification');
    if (settings.mode === 'off') throw unavailable();
    const channel = await this.channels.firstReady();
    if (!channel) throw unavailable();

    const issued = await this.prisma.$transaction(async (tx) => this.issue(tx, orderId, channel, settings), { timeout: TRANSACTION_TIMEOUT_MS });
    await this.send(issued, settings.codeTtlMinutes);
    await this.audit.recordSafely({
      actorId: null,
      actorType: requester.type,
      ipAddress: requester.type === 'customer' ? requester.ipAddress : null,
      action: 'order.phone_code_sent',
      entityType: 'order',
      entityId: orderId,
      after: { channel, sendsLeft: issued.answer.sendsLeft },
    });
    return issued.answer;
  }

  /** Has this order ever had a code? The outbox handler uses it so a replayed message never sends a second code. */
  async hasChallenge(orderId: string): Promise<boolean> {
    return (await this.prisma.confirmationChallenge.count({ where: { orderId } })) > 0;
  }

  async verify(orderId: string, code: string, ipAddress: string | null): Promise<PhoneCodeVerified> {
    const [settings, auto] = await Promise.all([this.settings.get('phone_verification'), this.settings.get('auto_confirmation')]);
    const outcome = await this.prisma.$transaction(
      async (tx) => {
        const result = await this.check(tx, orderId, code.trim(), settings.maxAttempts);
        // A verified phone can make the order qualify: the policy decides, in its own handler.
        if (result.kind === 'verified' && auto.enabled) {
          await this.outbox.enqueue(tx, { topic: AUTO_CONFIRMATION_TOPIC, aggregateType: 'order', aggregateId: orderId, payload: { orderId }, dedupKey: `order:${orderId}:${AUTO_CONFIRMATION_TOPIC}:phone_verified` });
        }
        return result;
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
    const audit = { actorId: null, actorType: 'customer' as const, ipAddress, entityType: 'order' as const, entityId: orderId };
    if (outcome.kind === 'verified') {
      await this.audit.recordSafely({ ...audit, action: 'order.phone_verified', after: { verifiedAt: outcome.verifiedAt.toISOString() } });
    }
    if (outcome.kind === 'locked' && outcome.justLocked) {
      await this.audit.recordSafely({ ...audit, action: 'order.phone_code_locked', after: { maxAttempts: settings.maxAttempts } });
    }
    if (outcome.kind === 'verified' || outcome.kind === 'already_verified') return { phoneVerified: true, verifiedAt: outcome.verifiedAt.toISOString() };
    throw VERIFY_REFUSALS[outcome.kind](outcome as never);
  }

  private async issue(
    tx: Tx,
    orderId: string,
    channel: PhoneCodeChannel,
    settings: { codeTtlMinutes: number; resendSeconds: number; maxSendsPerOrder: number; maxSendsPerPhonePerDay: number },
  ): Promise<Issued> {
    // Serialises concurrent sends for one order.
    const [order] = await tx.$queryRaw<{ id: string; order_number: string; status: string; locale: string; shipping_phone_e164: string; phone_verified_at: Date | null }[]>`
      SELECT id, order_number, status, locale, shipping_phone_e164, phone_verified_at FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    if (!order) throw new NotFoundException({ message: 'Order not found', code: 'order_not_found' });
    if (order.phone_verified_at) throw alreadyVerified();
    if (order.status !== 'awaiting_confirmation') throw closed();

    const challenges = await tx.confirmationChallenge.findMany({ where: { orderId }, select: { id: true, status: true, sendCount: true, lastSentAt: true } });
    if (challenges.some((challenge) => challenge.status === 'locked')) throw locked();
    const sentForOrder = challenges.reduce((sum, challenge) => sum + challenge.sendCount, 0);
    if (sentForOrder >= settings.maxSendsPerOrder) throw sendLimit();

    const now = new Date();
    const active = challenges.find((challenge) => challenge.status === 'active');
    if (active) {
      const waitMs = active.lastSentAt.getTime() + settings.resendSeconds * MS_PER_SECOND - now.getTime();
      if (waitMs > 0) throw tooSoon(Math.ceil(waitMs / MS_PER_SECOND));
    }
    if ((await this.sentToPhoneToday(tx, order.shipping_phone_e164, now)) >= settings.maxSendsPerPhonePerDay) throw sendLimit();

    const code = String(randomInt(0, CODE_SPACE)).padStart(PHONE_CODE_LENGTH, '0');
    const fields = { channel, codeHash: this.hash(orderId, code), attempts: 0, expiresAt: new Date(now.getTime() + settings.codeTtlMinutes * MS_PER_MINUTE), lastSentAt: now };
    const challenge = active
      ? await tx.confirmationChallenge.update({ where: { id: active.id }, data: { ...fields, sendCount: { increment: 1 } }, select: { id: true } })
      : await tx.confirmationChallenge.create({ data: { ...fields, orderId }, select: { id: true } });

    return {
      challengeId: challenge.id,
      channel,
      code,
      phone: order.shipping_phone_e164,
      locale: order.locale,
      orderNumber: order.order_number,
      answer: {
        channel,
        expiresAt: fields.expiresAt.toISOString(),
        resendAvailableAt: new Date(now.getTime() + settings.resendSeconds * MS_PER_SECOND).toISOString(),
        sendsLeft: settings.maxSendsPerOrder - sentForOrder - 1,
      },
    };
  }

  /** Codes sent to this phone in the last 24 hours, over all its orders (a resend counts again). */
  private async sentToPhoneToday(tx: Tx, phone: string, now: Date): Promise<number> {
    const result = await tx.confirmationChallenge.aggregate({
      where: { lastSentAt: { gte: new Date(now.getTime() - MS_PER_DAY) }, order: { shippingPhoneE164: phone } },
      _sum: { sendCount: true },
    });
    return result._sum.sendCount ?? 0;
  }

  /** After commit: no outbound call inside a transaction. A code that could not be sent is withdrawn. */
  private async send(issued: Issued, minutes: number): Promise<void> {
    const transport = issued.channel === 'sms' ? this.sms : this.whatsapp;
    try {
      await transport.send({ to: issued.phone, body: codeMessage(issued.locale, issued.code, issued.orderNumber, minutes), locale: issued.locale });
    } catch (error: unknown) {
      const reason = (error instanceof Error ? error.message : String(error)).slice(0, MAX_ERROR_LENGTH);
      this.logger.error(`Phone code for order ${issued.orderNumber} not sent by ${issued.channel}: ${reason}`);
      await this.prisma.confirmationChallenge.updateMany({ where: { id: issued.challengeId, status: 'active' }, data: { status: 'expired' } });
      throw new BadGatewayException({ message: 'The code could not be sent: try again later', code: 'code_not_sent' });
    }
  }

  private async check(tx: Tx, orderId: string, code: string, maxAttempts: number): Promise<VerifyOutcome> {
    const order = await tx.order.findUnique({ where: { id: orderId }, select: { phoneVerifiedAt: true } });
    if (order?.phoneVerifiedAt) return { kind: 'already_verified', verifiedAt: order.phoneVerifiedAt };
    // One verification at a time per challenge, so parallel guesses cannot exceed maxAttempts.
    const [challenge] = await tx.$queryRaw<ChallengeRow[]>`
      SELECT id, order_id AS "orderId", status, code_hash AS "codeHash", attempts, expires_at AS "expiresAt"
        FROM confirmation_challenges WHERE order_id = ${orderId}::uuid AND status IN ('active', 'locked')
       ORDER BY created_at DESC LIMIT 1 FOR UPDATE`;
    if (!challenge) return { kind: 'none' };
    if (challenge.status === 'locked') return { kind: 'locked', justLocked: false };

    const now = new Date();
    if (challenge.expiresAt <= now) {
      await tx.confirmationChallenge.update({ where: { id: challenge.id }, data: { status: 'expired' } });
      return { kind: 'expired' };
    }
    if (this.matches(orderId, code, challenge.codeHash)) {
      await tx.confirmationChallenge.update({ where: { id: challenge.id }, data: { status: 'verified', verifiedAt: now } });
      // Only the verification time: the order's status is the state machine's (auto-confirmation reads this later).
      await tx.order.update({ where: { id: orderId }, data: { phoneVerifiedAt: now } });
      return { kind: 'verified', verifiedAt: now };
    }
    const attempts = challenge.attempts + 1;
    const lockNow = attempts >= maxAttempts;
    await tx.confirmationChallenge.update({ where: { id: challenge.id }, data: { attempts, ...(lockNow ? { status: 'locked' } : {}) } });
    return lockNow ? { kind: 'locked', justLocked: true } : { kind: 'wrong', attemptsLeft: maxAttempts - attempts };
  }

  private hash(orderId: string, code: string): string {
    return createHmac('sha256', this.key).update(`${orderId}:${code}`).digest('hex');
  }

  private matches(orderId: string, code: string, storedHash: string): boolean {
    const given = Buffer.from(this.hash(orderId, code), 'hex');
    const stored = Buffer.from(storedHash, 'hex');
    return given.length === stored.length && timingSafeEqual(given, stored);
  }
}
