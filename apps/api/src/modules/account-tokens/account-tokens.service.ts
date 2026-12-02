import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@nuvora/database';
import { PrismaService } from '../../database/prisma.service.js';

export type TokenPurpose = 'verify_email' | 'reset_password' | 'change_email';

/** Who a token acts for: a customer account, or a staff user (the owner's own reset). */
export type TokenSubject = { customerAccountId: string } | { userId: string };

export type ConsumedToken = {
  subject: TokenSubject;
  newEmail: string | null;
  /** The sign-up data bound to this link (verify_email only). */
  pendingRegistration: Prisma.JsonValue | null;
};

type Writer = Pick<Prisma.TransactionClient, 'accountToken'>;

const TOKEN_BYTES = 32;
const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const SENDING_WINDOW_MS = MINUTES_PER_HOUR * MS_PER_MINUTE;
/** Links one requester (IP, IPv6 /64) may get for one account and purpose per hour. */
const MAX_PER_REQUESTER_PER_HOUR = 3;
/**
 * Ceiling per account and purpose, all requesters together: bounds mailbox
 * flooding, and is high enough that one requester cannot use it up alone.
 */
const MAX_PER_SUBJECT_PER_HOUR = 10;

const hashOf = (raw: string): string => createHash('sha256').update(raw).digest('hex');

const subjectColumns = (subject: TokenSubject): { customerAccountId: string } | { userId: string } =>
  'customerAccountId' in subject ? { customerAccountId: subject.customerAccountId } : { userId: subject.userId };

const subjectOf = (row: { customerAccountId: string | null; userId: string | null }): TokenSubject => {
  if (row.customerAccountId) return { customerAccountId: row.customerAccountId };
  if (row.userId) return { userId: row.userId };
  throw new Error('Account token without a subject'); // impossible: CHECK num_nonnulls(...) = 1
};

/**
 * The secret behind every e-mail link. The raw token (32 random bytes,
 * base64url) only ever travels in the link; the table keeps its SHA-256.
 * Single use, expiring, and a new token of the same purpose supersedes the
 * previous one, so only the latest link works.
 */
@Injectable()
export class AccountTokensService {
  constructor(private readonly prisma: PrismaService) {}

  async issue(
    subject: TokenSubject,
    purpose: TokenPurpose,
    ttlMs: number,
    options: { newEmail?: string; pendingRegistration?: Prisma.InputJsonValue; requestedFrom?: string; tx?: Writer } = {},
  ): Promise<string> {
    const writer = options.tx ?? this.prisma;
    const now = new Date();
    await writer.accountToken.updateMany({
      where: { ...subjectColumns(subject), purpose, usedAt: null },
      data: { usedAt: now },
    });
    const raw = randomBytes(TOKEN_BYTES).toString('base64url');
    await writer.accountToken.create({
      data: {
        ...subjectColumns(subject),
        purpose,
        tokenHash: hashOf(raw),
        newEmail: options.newEmail ?? null,
        requestedFrom: options.requestedFrom ?? null,
        ...(options.pendingRegistration === undefined ? {} : { pendingRegistration: options.pendingRegistration }),
        expiresAt: new Date(now.getTime() + ttlMs),
      },
    });
    return raw;
  }

  /**
   * Marks the token used and returns what it was for, or null when it is
   * unknown, already used, superseded, expired or meant for another purpose.
   * The conditional update makes a token usable once even under concurrency.
   */
  async consume(raw: string, purpose: TokenPurpose, tx: Writer): Promise<ConsumedToken | null> {
    const tokenHash = hashOf(raw);
    const now = new Date();
    const { count } = await tx.accountToken.updateMany({
      where: { tokenHash, purpose, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (!count) return null;
    const row = await tx.accountToken.findUniqueOrThrow({
      where: { tokenHash },
      select: { customerAccountId: true, userId: true, newEmail: true, pendingRegistration: true },
    });
    return { subject: subjectOf(row), newEmail: row.newEmail, pendingRegistration: row.pendingRegistration };
  }

  /** Links issued since `since`, optionally only those one requester asked for. */
  async recentIssuedCount(subject: TokenSubject, purpose: TokenPurpose, since: Date, requestedFrom?: string): Promise<number> {
    return this.prisma.accountToken.count({
      where: { ...subjectColumns(subject), purpose, createdAt: { gte: since }, ...(requestedFrom ? { requestedFrom } : {}) },
    });
  }

  /**
   * Sending limits: 3 links per hour per requester, 10 per hour in all. A
   * requester that used up its own share cannot block someone else's mail.
   */
  async sendingAllowed(subject: TokenSubject, purpose: TokenPurpose, requestedFrom: string): Promise<boolean> {
    const since = new Date(Date.now() - SENDING_WINDOW_MS);
    const [mine, all] = await Promise.all([
      this.recentIssuedCount(subject, purpose, since, requestedFrom),
      this.recentIssuedCount(subject, purpose, since),
    ]);
    return mine < MAX_PER_REQUESTER_PER_HOUR && all < MAX_PER_SUBJECT_PER_HOUR;
  }

  /** Every link still pending for this subject dies: after a password reset, change or e-mail change. */
  async revokeOutstanding(subject: TokenSubject, tx: Writer): Promise<void> {
    await tx.accountToken.updateMany({ where: { ...subjectColumns(subject), usedAt: null }, data: { usedAt: new Date() } });
  }
}
