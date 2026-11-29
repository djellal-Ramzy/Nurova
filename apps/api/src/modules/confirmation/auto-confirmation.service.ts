import { HttpException, Injectable, Logger } from '@nestjs/common';
import { RISK_LEVELS, type RiskLevel } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { PrismaService } from '../../database/prisma.service.js';
import { OrderTransitionService } from '../orders/order-transition.service.js';
import { SettingsService } from '../settings/settings.service.js';

type Tx = Prisma.TransactionClient;

export const AUTO_CONFIRMATION_TOPIC = 'auto_confirmation.evaluate';

const CENTS_PER_DINAR = 100;
const MONEY_DECIMALS = 2;

/** Why an order was or was not confirmed without a call. Stored in the history metadata when it is. */
export const AUTO_CONFIRMATION_REASONS = [
  'disabled',
  'not_awaiting_confirmation',
  'held_for_review',
  'customer_blocked',
  'risk_unknown',
  'risk_too_high',
  'total_too_high',
  'not_enough_delivered_orders',
  'phone_not_verified',
] as const;
export type AutoConfirmationReason = (typeof AUTO_CONFIRMATION_REASONS)[number];

export type AutoConfirmationResult = { confirmed: true; checks: Record<string, unknown> } | { confirmed: false; reasons: AutoConfirmationReason[] };

type Policy = { maxTotal: string; maxRiskLevel: string; minDeliveredOrders: number; requirePhoneVerified: boolean };

type Candidate = {
  status: string;
  confirmationStatus: string;
  holdReason: string | null;
  riskLevel: string | null;
  total: Prisma.Decimal;
  phoneVerifiedAt: Date | null;
  deliveredOrders: number;
  manualOverride: string | null;
};

const rank = (level: string): number => RISK_LEVELS.indexOf(level as RiskLevel);
const toCents = (decimal: string): number => Math.round(Number(decimal) * CENTS_PER_DINAR);

/** Each condition of the policy: the reason it fails, or null when it holds. */
const CONDITIONS: readonly ((order: Candidate, policy: Policy) => AutoConfirmationReason | null)[] = [
  (order) => (order.status === 'awaiting_confirmation' ? null : 'not_awaiting_confirmation'),
  (order) => (order.confirmationStatus === 'manual_review' || order.holdReason ? 'held_for_review' : null),
  (order) => (order.manualOverride === 'blocked' ? 'customer_blocked' : null),
  (order) => (order.riskLevel && rank(order.riskLevel) >= 0 ? null : 'risk_unknown'),
  (order, policy) => (order.riskLevel && rank(order.riskLevel) > rank(policy.maxRiskLevel) ? 'risk_too_high' : null),
  (order, policy) => (toCents(order.total.toFixed(MONEY_DECIMALS)) > toCents(policy.maxTotal) ? 'total_too_high' : null),
  (order, policy) => (order.deliveredOrders >= policy.minDeliveredOrders ? null : 'not_enough_delivered_orders'),
  (order, policy) => (policy.requirePhoneVerified && !order.phoneVerifiedAt ? 'phone_not_verified' : null),
];

/**
 * Auto-confirmation policy (spec §7.4): confirms an order without a call
 * (T2, system, method auto_policy) only when the policy is enabled and every
 * condition holds — risk at most `maxRiskLevel`, total at most `maxTotal`,
 * at least `minDeliveredOrders` delivered orders for this customer, phone
 * verified when `requirePhoneVerified`, and no hold. It reads the results of
 * risk review and phone verification; it never cancels, never verifies and
 * never clears a hold (the state machine's review_hold guard also refuses a
 * held order to the system).
 */
@Injectable()
export class AutoConfirmationService {
  private readonly logger = new Logger(AutoConfirmationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly transitions: OrderTransitionService,
  ) {}

  async evaluate(orderId: string): Promise<AutoConfirmationResult> {
    const settings = await this.settings.get('auto_confirmation');
    if (!settings.enabled) return { confirmed: false, reasons: ['disabled'] };
    const policy: Policy = settings;
    try {
      return await this.prisma.$transaction(async (tx) => this.evaluateWith(tx, orderId, policy));
    } catch (error: unknown) {
      // Held by the state machine (watchlist), or changed meanwhile: left for staff, never retried as an error.
      if (error instanceof HttpException) {
        this.logger.log(`Order ${orderId} not auto-confirmed: ${error.message}`);
        return { confirmed: false, reasons: ['held_for_review'] };
      }
      throw error;
    }
  }

  private async evaluateWith(tx: Tx, orderId: string, policy: Policy): Promise<AutoConfirmationResult> {
    // The row lock makes the checks and the confirmation one decision.
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    const order = await tx.order.findUnique({
      where: { id: orderId },
      select: {
        status: true,
        confirmationStatus: true,
        holdReason: true,
        riskLevel: true,
        total: true,
        phoneVerifiedAt: true,
        customer: { select: { riskProfile: { select: { deliveredOrders: true, manualOverride: true } } } },
      },
    });
    if (!order) return { confirmed: false, reasons: ['not_awaiting_confirmation'] };
    const candidate: Candidate = {
      ...order,
      deliveredOrders: order.customer.riskProfile?.deliveredOrders ?? 0,
      manualOverride: order.customer.riskProfile?.manualOverride ?? null,
    };
    const reasons = CONDITIONS.map((condition) => condition(candidate, policy)).filter((reason): reason is AutoConfirmationReason => reason !== null);
    if (reasons.length > 0) return { confirmed: false, reasons };

    const checks = {
      riskLevel: candidate.riskLevel,
      maxRiskLevel: policy.maxRiskLevel,
      total: candidate.total.toFixed(MONEY_DECIMALS),
      maxTotal: policy.maxTotal,
      deliveredOrders: candidate.deliveredOrders,
      minDeliveredOrders: policy.minDeliveredOrders,
      phoneVerified: Boolean(candidate.phoneVerifiedAt),
      requirePhoneVerified: policy.requirePhoneVerified,
    };
    await this.transitions.apply({ orderId, action: 'confirm', actor: { type: 'system' }, confirmationMethod: 'auto_policy', metadata: { autoConfirmation: checks } }, tx);
    return { confirmed: true, checks };
  }
}
