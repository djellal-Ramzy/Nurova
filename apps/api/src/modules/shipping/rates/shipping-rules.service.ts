import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { DeliveryMode, ShippingRuleView } from '@nuvora/contracts';
import type { Prisma } from '@nuvora/database';
import { PrismaService } from '../../../database/prisma.service.js';
import { AuditService, type AuditActor } from '../../audit/audit.service.js';

const DEFAULT_PRIORITY = 100;
const MONEY_DECIMALS = 2;

export type RuleInput = {
  providerId: string;
  wilayaId?: number | null;
  deliveryMode?: DeliveryMode | null;
  minWeightGrams?: number | null;
  maxWeightGrams?: number | null;
  priority?: number;
  freeShippingMin?: string | null;
};

export type RuleChange = Partial<Omit<RuleInput, 'providerId'>> & { isActive?: boolean };

const RULE_INCLUDE = { provider: { select: { id: true, code: true, name: true } } } satisfies Prisma.ShippingRuleInclude;
type RuleRow = Prisma.ShippingRuleGetPayload<{ include: typeof RULE_INCLUDE }>;

const toView = (row: RuleRow): ShippingRuleView => ({
  id: row.id,
  provider: row.provider,
  wilayaId: row.wilayaId,
  deliveryMode: row.deliveryMode as DeliveryMode | null,
  minWeightGrams: row.minWeightGrams,
  maxWeightGrams: row.maxWeightGrams,
  priority: row.priority,
  freeShippingMin: row.freeShippingMin?.toFixed(MONEY_DECIMALS) ?? null,
  isActive: row.isActive,
});

const invalid = (fields: Record<string, string>): BadRequestException => new BadRequestException({ message: 'Some values are invalid', code: 'invalid_rule', fields });

/**
 * Routing rules: which provider serves a destination first when the
 * customer does not choose (lower priority first; an empty field matches
 * everything), and the free-shipping threshold. Delivery options (task S6)
 * read them; nothing here calls a provider.
 */
@Injectable()
export class ShippingRulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<ShippingRuleView[]> {
    const rows = await this.prisma.shippingRule.findMany({ include: RULE_INCLUDE, orderBy: [{ isActive: 'desc' }, { priority: 'asc' }] });
    return rows.map(toView);
  }

  async create(input: RuleInput, actor: AuditActor): Promise<ShippingRuleView> {
    if (!(await this.prisma.deliveryProvider.findFirst({ where: { id: input.providerId, isSupported: true }, select: { id: true } }))) throw invalid({ providerId: 'Unknown provider' });
    await this.check({ ...input, wilayaId: input.wilayaId ?? null, minWeightGrams: input.minWeightGrams ?? null, maxWeightGrams: input.maxWeightGrams ?? null });
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.shippingRule.create({
        data: {
          providerId: input.providerId,
          wilayaId: input.wilayaId ?? null,
          deliveryMode: input.deliveryMode ?? null,
          minWeightGrams: input.minWeightGrams ?? null,
          maxWeightGrams: input.maxWeightGrams ?? null,
          priority: input.priority ?? DEFAULT_PRIORITY,
          freeShippingMin: input.freeShippingMin ?? null,
        },
        include: RULE_INCLUDE,
      });
      await this.record(tx, actor, row.id, undefined, toView(row));
      return toView(row);
    });
  }

  async update(ruleId: string, change: RuleChange, actor: AuditActor): Promise<ShippingRuleView> {
    const current = await this.prisma.shippingRule.findUnique({ where: { id: ruleId }, include: RULE_INCLUDE });
    if (!current) throw new NotFoundException({ message: 'Rule not found', code: 'rule_not_found' });
    await this.check({
      wilayaId: change.wilayaId === undefined ? current.wilayaId : change.wilayaId,
      minWeightGrams: change.minWeightGrams === undefined ? current.minWeightGrams : change.minWeightGrams,
      maxWeightGrams: change.maxWeightGrams === undefined ? current.maxWeightGrams : change.maxWeightGrams,
    });
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.shippingRule.update({ where: { id: ruleId }, data: change, include: RULE_INCLUDE });
      await this.record(tx, actor, row.id, toView(current), toView(row));
      return toView(row);
    });
  }

  private async check(rule: { wilayaId: number | null; minWeightGrams: number | null; maxWeightGrams: number | null }): Promise<void> {
    if (rule.minWeightGrams !== null && rule.maxWeightGrams !== null && rule.minWeightGrams > rule.maxWeightGrams) {
      throw invalid({ maxWeightGrams: 'Must be at least the minimum weight' });
    }
    if (rule.wilayaId !== null && !(await this.prisma.wilaya.findUnique({ where: { id: rule.wilayaId }, select: { id: true } }))) throw invalid({ wilayaId: 'Unknown wilaya' });
  }

  private async record(tx: Prisma.TransactionClient, actor: AuditActor, ruleId: string, before: object | undefined, after: object): Promise<void> {
    await this.audit.record(
      { ...actor, action: 'shipping.rule_changed', entityType: 'shipping_rule', entityId: ruleId, before: before as Record<string, unknown> | undefined, after: after as Record<string, unknown> },
      tx,
    );
  }
}
