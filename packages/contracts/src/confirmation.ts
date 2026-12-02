import type { CancelReason, ConfirmationStatus, OrderStatus } from './orders.js';
import type { DeliveryMode } from './shipping.js';

/**
 * Staff confirmation by phone (spec §7.1): the call queue hands each agent
 * one order at a time (locked for confirmation.callLockMinutes), and every
 * call is recorded with its outcome.
 */
export const CALL_OUTCOMES = ['confirmed', 'confirmed_modified', 'callback', 'no_answer', 'invalid_phone', 'cancelled', 'suspicious'] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];

export type ConfirmationCall = { attemptNo: number; outcome: string; agentName: string | null; durationSec: number | null; callbackAt: string | null; note: string | null; at: string };
export type ConfirmationNote = { body: string; authorName: string | null; at: string };

/** What an agent needs on the phone: who to call, what was ordered, what happened before. */
export type ConfirmationQueueItem = {
  orderId: string;
  orderNumber: string;
  /** Send back on edits (stale_order on mismatch). */
  version: number;
  status: OrderStatus;
  confirmationStatus: ConfirmationStatus;
  createdAt: string;
  /** Held for staff review (risk): confirming needs a comment. */
  held: boolean;
  holdReason: string | null;
  riskLevel: string | null;
  customer: { fullName: string; phone: string; phoneAlt: string | null };
  delivery: { mode: DeliveryMode; wilayaName: string; communeName: string | null; addressLine: string | null; stopDeskName: string | null };
  items: { title: string; variantTitle: string | null; sku: string; quantity: number; lineTotal: string }[];
  total: string;
  codAmount: string;
  customerNote: string | null;
  attemptCount: number;
  maxAttempts: number;
  callbackAt: string | null;
  /** The lock is the caller's until then; another agent may take the order after. */
  lockedUntil: string;
  calls: ConfirmationCall[];
  notes: ConfirmationNote[];
};

export type RecordCallRequest = {
  outcome: CallOutcome;
  durationSec?: number;
  /** Required for "callback". */
  callbackAt?: string;
  /** What the customer changed on the phone (recorded; edits themselves are a separate action). */
  changes?: Record<string, unknown>;
  note?: string;
  /** Required for "cancelled". */
  cancelReason?: CancelReason;
};

export type RecordCallResult = {
  status: OrderStatus;
  confirmationStatus: ConfirmationStatus;
  attemptCount: number;
  callbackAt: string | null;
  /** The call reached confirmation.maxCallAttempts: the order was cancelled as unreachable. */
  cancelledAsUnreachable: boolean;
};

export type AddOrderNoteRequest = { body: string };

/**
 * Phone verification (spec §7.2): a one-time code sent to the order's phone
 * by SMS or WhatsApp. A verified code records phone_verified_at; it never
 * confirms the order by itself. Off until a messaging provider exists.
 */
export const PHONE_CODE_LENGTH = 6;
export const PHONE_CODE_CHANNELS = ['sms', 'whatsapp'] as const;
export type PhoneCodeChannel = (typeof PHONE_CODE_CHANNELS)[number];
export const PHONE_CHALLENGE_STATUSES = ['active', 'verified', 'expired', 'locked'] as const;
export type PhoneChallengeStatus = (typeof PHONE_CHALLENGE_STATUSES)[number];

/** Answer to POST /order-access/:n/phone-code. */
export type PhoneCodeSent = {
  channel: PhoneCodeChannel;
  expiresAt: string;
  /** A new code can be asked for from then on. */
  resendAvailableAt: string;
  /** Codes this order may still receive. */
  sendsLeft: number;
};

export type VerifyPhoneCodeRequest = { code: string };

/** Answer to POST /order-access/:n/phone-code/verify. */
export type PhoneCodeVerified = { phoneVerified: true; verifiedAt: string };
