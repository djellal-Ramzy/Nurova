import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  RISK_RULE_KEYS,
  RISK_RULE_MAX_WEIGHT,
  WATCHLIST_MAX_DAYS,
  type AddWatchlistRequest,
  type RiskOverride,
  type RiskOverrideView,
  type RiskRuleKey,
  type RiskRuleView,
  type SetRiskOverrideRequest,
  type UpdateRiskRuleRequest,
  type WatchlistEntryView,
  type WatchlistSeverity,
} from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { normalizeAlgerianPhone } from '@nuvora/validation';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { DEFAULT_RISK_RULES } from './risk-engine.js';

/** Who changes risk settings, for the audit log. */
export type RiskStaff = { id: string; ipAddress?: string | null };

const MS_PER_DAY = 86_400_000;
const REASON_MIN_LENGTH = 3;
const WATCHLIST_PAGE_SIZE = 100;

const isRuleKey = (key: string): key is RiskRuleKey => (RISK_RULE_KEYS as readonly string[]).includes(key);
const invalid = (field: string, message: string): BadRequestException => new BadRequestException({ message, code: 'invalid_risk_change', fields: { [field]: message } });

const numericParams = (value: unknown): Record<string, number> => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).flatMap(([key, entry]) => (typeof entry === 'number' && Number.isFinite(entry) ? [[key, entry]] : [])));
};

const defaultParamsOf = (key: RiskRuleKey): Record<string, number> => numericParams(DEFAULT_RISK_RULES[key].params);

const phoneOf = (raw: string): string => {
  const phone = normalizeAlgerianPhone(raw);
  if (!phone) throw invalid('phone', 'Enter an Algerian phone number');
  return phone;
};

const reasonOf = (raw: string | undefined, field = 'reason'): string => {
  const reason = raw?.trim() ?? '';
  if (reason.length < REASON_MIN_LENGTH) throw invalid(field, 'Give a reason');
  return reason;
};

type WatchlistRow = Prisma.WatchlistEntryGetPayload<{ include: { addedBy: { select: { fullName: true } } } }>;

const toEntry = (row: WatchlistRow, now: Date): WatchlistEntryView => ({
  id: row.id,
  phone: row.phoneE164,
  reason: row.reason,
  severity: row.severity as WatchlistSeverity,
  source: row.source,
  addedByName: row.addedBy?.fullName ?? null,
  createdAt: row.createdAt.toISOString(),
  expiresAt: row.expiresAt.toISOString(),
  liftedAt: row.liftedAt?.toISOString() ?? null,
  liftReason: row.liftReason,
  active: row.liftedAt === null && row.expiresAt > now,
});

/**
 * Risk administration (spec §12, task D4). Rules: weight (± RISK_RULE_MAX_WEIGHT),
 * numeric parameters (only the rule's own keys) and activation; each change
 * bumps the rule's version, so assessments record which version applied.
 * Watchlist: a phone with a reason and an expiry of at most WATCHLIST_MAX_DAYS;
 * lifting needs a reason. Overrides: a customer marked trusted or blocked
 * (with a reason), read by the next assessment. Every change is audited.
 */
@Injectable()
export class RiskAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async rules(): Promise<RiskRuleView[]> {
    const rows = await this.prisma.riskRule.findMany({ orderBy: { key: 'asc' } });
    const order = new Map(RISK_RULE_KEYS.map((key, index) => [key, index]));
    return rows
      .filter((row) => isRuleKey(row.key))
      .map((row) => this.toRule(row))
      .toSorted((a, b) => (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0));
  }

  async updateRule(key: string, request: UpdateRiskRuleRequest, staff: RiskStaff): Promise<RiskRuleView> {
    if (!isRuleKey(key)) throw new NotFoundException({ message: 'Rule not found', code: 'risk_rule_not_found' });
    if (request.weight !== undefined && (!Number.isInteger(request.weight) || Math.abs(request.weight) > RISK_RULE_MAX_WEIGHT)) {
      throw invalid('weight', `Use a whole number between -${RISK_RULE_MAX_WEIGHT} and ${RISK_RULE_MAX_WEIGHT}`);
    }
    const allowed = defaultParamsOf(key);
    const params = request.params ?? {};
    const unknown = Object.keys(params).find((name) => !(name in allowed));
    if (unknown) throw invalid(`params.${unknown}`, 'This rule has no such setting');
    const bad = Object.entries(params).find(([, value]) => typeof value !== 'number' || !Number.isFinite(value) || value < 0);
    if (bad) throw invalid(`params.${bad[0]}`, 'Use a number from 0');

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.riskRule.findUniqueOrThrow({ where: { key } });
      const nextParams = { ...allowed, ...numericParams(current.params), ...params };
      const updated = await tx.riskRule.update({
        where: { key },
        data: {
          ...(request.weight === undefined ? {} : { weight: request.weight }),
          ...(request.isActive === undefined ? {} : { isActive: request.isActive }),
          params: nextParams,
          version: { increment: 1 },
        },
      });
      await this.audit.record(
        {
          actorId: staff.id,
          ipAddress: staff.ipAddress ?? null,
          action: 'risk.rule_updated',
          entityType: 'risk_rule',
          entityId: key,
          before: { weight: current.weight, isActive: current.isActive, params: numericParams(current.params), version: current.version },
          after: { weight: updated.weight, isActive: updated.isActive, params: nextParams, version: updated.version },
        },
        tx,
      );
      return this.toRule(updated);
    });
  }

  /** Active entries first (newest first), then the rest; `phone` narrows to one number in any format. */
  async watchlist(filter: { phone?: string; active?: boolean }): Promise<WatchlistEntryView[]> {
    const now = new Date();
    const phone = filter.phone?.trim() ? phoneOf(filter.phone) : undefined;
    const where: Prisma.WatchlistEntryWhereInput = {
      ...(phone ? { phoneE164: phone } : {}),
      ...(filter.active ? { liftedAt: null, expiresAt: { gt: now } } : {}),
    };
    const rows = await this.prisma.watchlistEntry.findMany({ where, include: { addedBy: { select: { fullName: true } } }, orderBy: { createdAt: 'desc' }, take: WATCHLIST_PAGE_SIZE });
    return rows.map((row) => toEntry(row, now)).toSorted((a, b) => Number(b.active) - Number(a.active));
  }

  async addToWatchlist(request: AddWatchlistRequest, staff: RiskStaff): Promise<WatchlistEntryView> {
    const phone = phoneOf(request.phone);
    const reason = reasonOf(request.reason);
    if (!Number.isInteger(request.days) || request.days < 1 || request.days > WATCHLIST_MAX_DAYS) throw invalid('days', `Choose between 1 and ${WATCHLIST_MAX_DAYS} days`);
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.watchlistEntry.create({
        data: { phoneE164: phone, reason, severity: request.severity, source: 'manual', addedById: staff.id, expiresAt: new Date(now.getTime() + request.days * MS_PER_DAY) },
        include: { addedBy: { select: { fullName: true } } },
      });
      await this.audit.record(
        { actorId: staff.id, ipAddress: staff.ipAddress ?? null, action: 'watchlist.added', entityType: 'watchlist_entry', entityId: row.id, after: { severity: row.severity, reason, days: request.days, expiresAt: row.expiresAt.toISOString() } },
        tx,
      );
      return toEntry(row, now);
    });
  }

  async lift(id: string, rawReason: string, staff: RiskStaff): Promise<WatchlistEntryView> {
    const reason = reasonOf(rawReason);
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.watchlistEntry.updateMany({ where: { id, liftedAt: null }, data: { liftedAt: now, liftReason: reason } });
      const row = await tx.watchlistEntry.findUnique({ where: { id }, include: { addedBy: { select: { fullName: true } } } });
      if (!row) throw new NotFoundException({ message: 'Watchlist entry not found', code: 'watchlist_entry_not_found' });
      if (count === 0) throw new ConflictException({ message: 'This entry is already lifted', code: 'already_lifted' });
      await this.audit.record({ actorId: staff.id, ipAddress: staff.ipAddress ?? null, action: 'watchlist.lifted', entityType: 'watchlist_entry', entityId: id, after: { reason } }, tx);
      return toEntry(row, now);
    });
  }

  async overrides(): Promise<RiskOverrideView[]> {
    const rows = await this.prisma.customerRiskProfile.findMany({
      where: { manualOverride: { not: null } },
      include: { customer: { select: { phoneE164: true, fullName: true } } },
      orderBy: { updatedAt: 'desc' },
    });
    return rows.map((row) => ({
      customerId: row.customerId,
      phone: row.customer.phoneE164,
      fullName: row.customer.fullName,
      override: row.manualOverride as RiskOverride,
      reason: row.overrideReason,
      deliveredOrders: row.deliveredOrders,
      refusedOrders: row.refusedOrders,
    }));
  }

  /** Marks the customer of a phone (they must have ordered before); the next assessment reads it. */
  async setOverride(request: SetRiskOverrideRequest, staff: RiskStaff): Promise<RiskOverrideView | null> {
    const phone = phoneOf(request.phone);
    const reason = reasonOf(request.reason);
    return this.prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({ where: { phoneE164: phone }, select: { id: true, fullName: true, riskProfile: true } });
      if (!customer) throw new NotFoundException({ message: 'No customer has ordered with this phone', code: 'customer_not_found' });
      const before = customer.riskProfile?.manualOverride ?? null;
      const profile = await tx.customerRiskProfile.upsert({
        where: { customerId: customer.id },
        create: { customerId: customer.id, manualOverride: request.override, overrideReason: request.override ? reason : null },
        update: { manualOverride: request.override, overrideReason: request.override ? reason : null },
      });
      await this.audit.record(
        { actorId: staff.id, ipAddress: staff.ipAddress ?? null, action: 'risk.override_set', entityType: 'customer', entityId: customer.id, before: { override: before }, after: { override: request.override, reason } },
        tx,
      );
      if (!request.override) return null;
      return { customerId: customer.id, phone, fullName: customer.fullName, override: request.override, reason, deliveredOrders: profile.deliveredOrders, refusedOrders: profile.refusedOrders };
    });
  }

  private toRule(row: { key: string; name: string; description: string | null; weight: number; params: Prisma.JsonValue; isActive: boolean; version: number; updatedAt: Date }): RiskRuleView {
    const key = row.key as RiskRuleKey;
    const defaults = defaultParamsOf(key);
    return {
      key,
      name: row.name,
      description: row.description,
      weight: row.weight,
      params: { ...defaults, ...numericParams(row.params) },
      defaultParams: defaults,
      defaultWeight: DEFAULT_RISK_RULES[key].weight,
      isActive: row.isActive,
      version: row.version,
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
