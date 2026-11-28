import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { RISK_RULE_KEYS, type DeliveryMode } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { PrismaService } from '../../database/prisma.service.js';
import { assess, DEFAULT_RISK_RULES, windowsOf, type RiskContext, type RiskResult, type RiskRuleRow } from './risk-engine.js';

type Tx = Prisma.TransactionClient;

/** What is known about an order before it exists (spec §9 step 4). */
export type RiskInput = {
  phoneE164: string;
  phoneAlt?: string | null;
  fullName: string;
  addressLine?: string | null;
  deliveryMode: DeliveryMode;
  total: string;
  /** Null when the store does not keep IP hashes (privacy setting) or the IP is unknown. */
  ipHash: string | null;
  /** The order being re-assessed (phone or address edited): left out of its own counts. */
  excludeOrderId?: string;
};

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const SEED_LOCK = 'nuvora:risk:rules';

/** Orders still in play: a second one from the same phone may be a duplicate. */
const OPEN_STATUSES = ['awaiting_confirmation', 'confirmed', 'preparing', 'ready_to_ship'];

/**
 * Loads the context of an order, then scores it with the pure engine. Reads
 * only: the caller (OrderCreationService) records the assessment in its own
 * transaction with `record`.
 */
@Injectable()
export class RiskService implements OnApplicationBootstrap {
  constructor(private readonly prisma: PrismaService) {}

  /** Adds missing default rules; never changes a rule staff may have edited. */
  async onApplicationBootstrap(): Promise<void> {
    await this.seedDefaults();
  }

  async seedDefaults(): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${SEED_LOCK}))`;
      const created = await tx.riskRule.createMany({
        data: RISK_RULE_KEYS.map((key) => ({ key, ...DEFAULT_RISK_RULES[key] })),
        skipDuplicates: true,
      });
      return created.count;
    });
  }

  async assess(input: RiskInput, tx?: Tx): Promise<RiskResult> {
    const db = tx ?? this.prisma;
    const rules: RiskRuleRow[] = await db.riskRule.findMany({ select: { key: true, weight: true, params: true, isActive: true, version: true } });
    return assess(await this.contextOf(input, rules, db), rules);
  }

  /** Stores an assessment of an order and copies its score and level onto it. */
  async record(orderId: string, result: RiskResult, tx: Tx): Promise<void> {
    await tx.riskAssessment.create({
      data: {
        orderId,
        score: result.score,
        level: result.level,
        triggeredRules: result.reasons as unknown as Prisma.InputJsonValue,
        rulesetVersion: result.rulesetVersion,
        duplicateOfOrderId: result.duplicateOfOrderId,
      },
    });
    await tx.order.update({ where: { id: orderId }, data: { riskScore: result.score, riskLevel: result.level } });
  }

  private async contextOf(input: RiskInput, rules: readonly RiskRuleRow[], db: Tx | PrismaService): Promise<RiskContext> {
    const now = Date.now();
    const windows = windowsOf(rules);
    const notThis = input.excludeOrderId ? { id: { not: input.excludeOrderId } } : {};
    const burstSince = windows.burstMinutes === null ? null : new Date(now - windows.burstMinutes * MS_PER_MINUTE);
    const [customer, watchlist, byPhone, byIp, duplicate] = await Promise.all([
      db.customer.findUnique({ where: { phoneE164: input.phoneE164 }, select: { riskProfile: { select: { deliveredOrders: true, refusedOrders: true, cancelledOrders: true, manualOverride: true } } } }),
      db.watchlistEntry.findFirst({
        where: { phoneE164: input.phoneE164, liftedAt: null, expiresAt: { gt: new Date(now) } },
        // block_cod first: the strictest entry decides.
        orderBy: [{ severity: 'asc' }, { createdAt: 'desc' }],
        select: { severity: true, reason: true },
      }),
      burstSince ? db.order.count({ where: { shippingPhoneE164: input.phoneE164, createdAt: { gte: burstSince }, ...notThis } }) : Promise.resolve(0),
      burstSince && input.ipHash ? db.order.count({ where: { ipHash: input.ipHash, createdAt: { gte: burstSince }, ...notThis } }) : Promise.resolve(null),
      windows.duplicateHours === null
        ? Promise.resolve(null)
        : db.order.findFirst({
            where: { shippingPhoneE164: input.phoneE164, status: { in: OPEN_STATUSES }, createdAt: { gte: new Date(now - windows.duplicateHours * MS_PER_HOUR) }, ...notThis },
            orderBy: { createdAt: 'desc' },
            select: { id: true, orderNumber: true },
          }),
    ]);
    return {
      phoneE164: input.phoneE164,
      phoneAlt: input.phoneAlt ?? null,
      fullName: input.fullName,
      addressLine: input.addressLine ?? null,
      deliveryMode: input.deliveryMode,
      total: input.total,
      profile: customer?.riskProfile ?? null,
      watchlist,
      recentOrdersByPhone: byPhone,
      recentOrdersByIp: byIp,
      duplicateOf: duplicate ? { orderId: duplicate.id, orderNumber: duplicate.orderNumber } : null,
    };
  }
}
