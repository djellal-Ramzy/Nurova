import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@nuvora/database';
import { currentRequestContext } from '../../common/request-context/request-context.js';
import { PrismaService } from '../../database/prisma.service.js';

export const AUDIT_ACTIONS = [
  'auth.login_succeeded',
  'auth.login_failed',
  'auth.login_blocked',
  'auth.logout',
  'auth.logout_all',
  'auth.refresh_reuse_detected',
  'auth.access_denied',
  'auth.password_changed',
  'auth.password_reset_requested',
  'auth.password_reset',
  'session.revoked',
  'user.created',
  'user.updated',
  'user.activated',
  'user.deactivated',
  'user.role_changed',
  'user.password_reset',
  'user.deleted',
  'user.sessions_revoked',
  'role.permissions_changed',
  'customer.email_verified',
  'customer.login_succeeded',
  'customer.login_failed',
  'customer.login_blocked',
  'customer.logout',
  'customer.refresh_reuse_detected',
  'customer.password_reset',
  'customer.password_changed',
  'customer.email_changed',
  'customer.session_revoked',
  'customer.account_deleted',
  'customer.google_linked',
  'customer.google_login_succeeded',
  'customer.onboarding_completed',
  'customer.status_changed',
  'customer.sessions_revoked',
  'customer.verification_resent',
  'settings.updated',
  'order.status_changed',
  /** Tracking lookups locked for an order number or an IP after too many wrong phones. */
  'order.lookup_locked',
  /** A confirmation call recorded by staff (outcome, duration, callback). */
  'order.call_recorded',
  'order.note_added',
  /** A phone verification code sent to the order's phone (never the code itself). */
  'order.phone_code_sent',
  'order.phone_verified',
  /** Too many wrong codes: the order's phone verification is locked. */
  'order.phone_code_locked',
  /** Staff changed an order's customer, delivery or lines (changed fields and totals). */
  'order.edited',
  /** Orders exported (filters and row count; never the rows). */
  'order.exported',
  /** A risk rule's weight, parameters or activation changed (spec §12). */
  'risk.rule_updated',
  /** A customer marked trusted or blocked by staff, or the mark removed. */
  'risk.override_set',
  'watchlist.added',
  'watchlist.lifted',
  /** A shipment requested from a carrier (attempt n), cancelled at it, or an unknown outcome resolved by staff. */
  'shipment.requested',
  'shipment.cancelled',
  'shipment.reconciled',
  /** A shipment given to a carrier outside any API, and the status updates staff enter for it. */
  'shipment.manual_recorded',
  'shipment.status_recorded',
  'shipping.connection_created',
  'shipping.connection_updated',
  'shipping.connection_tested',
  'shipping.credentials_rotated',
  'shipping.default_changed',
  'shipping.connection_disconnected',
  'shipping.webhook_token_issued',
  'return.created',
  'return.received',
  'return.inspected',
  'return.approved',
  'customer.note_added',
  'shipping.sync_started',
  'shipping.mapping_changed',
  'shipping.rate_changed',
  'shipping.rule_changed',
  'shipping.file_imported',
  'content.page_updated',
  'content.section_created',
  'content.section_updated',
  'content.section_deleted',
  'content.sections_reordered',
  'content.sections_imported',
  'discount.created',
  'discount.updated',
  'discount.deleted',
  'discount.code_created',
  'discount.code_updated',
  'discount.banner_changed',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export type AuditOutcome = 'success' | 'failure' | 'denied';

/** Total over AUDIT_ACTIONS: adding an action without its outcome is a compile error. */
const OUTCOME_OF: Readonly<Record<AuditAction, AuditOutcome>> = {
  'auth.login_succeeded': 'success',
  'auth.login_failed': 'failure',
  'auth.login_blocked': 'denied',
  'auth.logout': 'success',
  'auth.logout_all': 'success',
  'auth.refresh_reuse_detected': 'failure',
  'auth.access_denied': 'denied',
  'auth.password_changed': 'success',
  'auth.password_reset_requested': 'success',
  'auth.password_reset': 'success',
  'session.revoked': 'success',
  'user.created': 'success',
  'user.updated': 'success',
  'user.activated': 'success',
  'user.deactivated': 'success',
  'user.role_changed': 'success',
  'user.password_reset': 'success',
  'user.deleted': 'success',
  'user.sessions_revoked': 'success',
  'role.permissions_changed': 'success',
  'customer.email_verified': 'success',
  'customer.login_succeeded': 'success',
  'customer.login_failed': 'failure',
  'customer.login_blocked': 'denied',
  'customer.logout': 'success',
  'customer.refresh_reuse_detected': 'failure',
  'customer.password_reset': 'success',
  'customer.password_changed': 'success',
  'customer.email_changed': 'success',
  'customer.session_revoked': 'success',
  'customer.account_deleted': 'success',
  'customer.google_linked': 'success',
  'customer.google_login_succeeded': 'success',
  'customer.onboarding_completed': 'success',
  'customer.status_changed': 'success',
  'customer.sessions_revoked': 'success',
  'customer.verification_resent': 'success',
  'settings.updated': 'success',
  'order.status_changed': 'success',
  'order.lookup_locked': 'denied',
  'order.call_recorded': 'success',
  'order.note_added': 'success',
  'order.phone_code_sent': 'success',
  'order.phone_verified': 'success',
  'order.phone_code_locked': 'denied',
  'order.edited': 'success',
  'order.exported': 'success',
  'risk.rule_updated': 'success',
  'risk.override_set': 'success',
  'watchlist.added': 'success',
  'watchlist.lifted': 'success',
  'shipment.requested': 'success',
  'shipment.cancelled': 'success',
  'shipment.reconciled': 'success',
  'shipment.manual_recorded': 'success',
  'shipment.status_recorded': 'success',
  'shipping.connection_created': 'success',
  'shipping.connection_updated': 'success',
  'shipping.connection_tested': 'success',
  'shipping.credentials_rotated': 'success',
  'shipping.default_changed': 'success',
  'shipping.connection_disconnected': 'success',
  'shipping.webhook_token_issued': 'success',
  'return.created': 'success',
  'return.received': 'success',
  'return.inspected': 'success',
  'return.approved': 'success',
  'customer.note_added': 'success',
  'shipping.sync_started': 'success',
  'shipping.mapping_changed': 'success',
  'shipping.rate_changed': 'success',
  'shipping.rule_changed': 'success',
  'shipping.file_imported': 'success',
  'content.page_updated': 'success',
  'content.section_created': 'success',
  'content.section_updated': 'success',
  'content.section_deleted': 'success',
  'content.sections_reordered': 'success',
  'content.sections_imported': 'success',
  'discount.created': 'success',
  'discount.updated': 'success',
  'discount.deleted': 'success',
  'discount.code_created': 'success',
  'discount.code_updated': 'success',
  'discount.banner_changed': 'success',
};

export type AuditActorType = 'user' | 'system' | 'customer' | 'webhook';
export type AuditEntityType =
  | 'user'
  | 'role'
  | 'session'
  | 'auth_identity'
  | 'route'
  | 'customer_account'
  | 'settings'
  | 'order'
  | 'shipping_connection'
  | 'return'
  | 'shipping_rule'
  | 'risk_rule'
  | 'customer'
  | 'watchlist_entry'
  | 'shipment'
  | 'page'
  | 'homepage_section'
  | 'discount';

export type AuditActor = {
  actorId: string | null;
  actorType?: AuditActorType;
  ipAddress?: string | null;
};

export type AuditEntry = AuditActor & {
  action: AuditAction;
  entityType: AuditEntityType;
  entityId: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
};

type AuditWriter = Pick<Prisma.TransactionClient, 'auditLog'>;

const REDACTED = '[redacted]';

// Keys that could carry a credential, whatever their casing or position.
// Matches "password", "passwordHash", "refreshToken", "totpSecret", "csrf";
// rejects "fullName", "email", "roleKey".
// https://regex101.com/?flavor=javascript&flags=i&regex=password%7Ctoken%7Csecret%7Chash%7Ccsrf%7Ccookie%7Cauthorization&testString=password%0ApasswordHash%0ArefreshToken%0AtotpSecret%0Acsrf%0AfullName%0Aemail%0AroleKey
const SENSITIVE_KEY = /password|token|secret|hash|csrf|cookie|authorization/i;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  !(value instanceof Date);

/** Defence in depth: callers must not pass secrets, but if one slips in it never reaches the table. */
export const redactSensitive = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(redactSensitive);
  if (!isPlainObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, nested]) => [
      key,
      SENSITIVE_KEY.test(key) ? REDACTED : redactSensitive(nested),
    ]),
  );
};

const toJson = (
  value: Record<string, unknown> | undefined,
): Prisma.InputJsonValue | undefined =>
  value === undefined
    ? undefined
    : (JSON.parse(
        JSON.stringify(redactSensitive(value)),
      ) as Prisma.InputJsonValue); // JSON round-trip yields a JSON-safe value (dates → ISO strings)

/**
 * Append-only audit trail. The table rejects UPDATE/DELETE by trigger
 * (migration 0002); this service only ever inserts.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Writes inside the caller's transaction when one is given, so the audit row commits with the change. */
  async record(
    entry: AuditEntry,
    writer: AuditWriter = this.prisma,
  ): Promise<void> {
    const context = currentRequestContext();
    await writer.auditLog.create({
      data: {
        actorId: entry.actorId,
        actorType: entry.actorType ?? (entry.actorId ? 'user' : 'system'),
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        before: toJson(entry.before),
        after: toJson(entry.after),
        ipAddress: entry.ipAddress ?? null,
        userAgent: context?.userAgent ?? null,
        requestId: context?.requestId ?? null,
        outcome: OUTCOME_OF[entry.action],
      },
    });
  }

  /**
   * For events that must not fail the request (e.g. a failed login): the
   * caller's outcome stands even if the audit insert fails, but it is logged.
   */
  async recordSafely(entry: AuditEntry): Promise<void> {
    try {
      await this.record(entry);
    } catch (error: unknown) {
      this.logger.error(
        `Audit write failed for ${entry.action}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
