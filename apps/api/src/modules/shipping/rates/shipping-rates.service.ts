import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { DeliveryMode, RateSource, ShippingRateView } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';

type ShippingRate = Prisma.ShippingRateGetPayload<object>;
import { PrismaService } from '../../../database/prisma.service.js';
import { AuditService, type AuditActor } from '../../audit/audit.service.js';
import { SettingsService } from '../../settings/settings.service.js';
import { ConnectionContextFactory } from '../connections/connection-context.factory.js';

const MS_PER_HOUR = 3_600_000;
const MONEY_DECIMALS = 2;
const UNIQUE_VIOLATION = 'P2002';

export type RateInput = {
  wilayaId: number;
  deliveryMode: DeliveryMode;
  maxWeightGrams?: number | null;
  customerFee: string;
  carrierCost: string;
  returnCost?: string | null;
  extraPerKg?: string | null;
};

export type RateChange = { customerFee?: string; carrierCost?: string; returnCost?: string | null; extraPerKg?: string | null; isActive?: boolean };

export type RateQuery = { connectionId: string; wilayaId: number; deliveryMode: DeliveryMode; weightGrams: number; now: Date };

const RATE_INCLUDE = { wilaya: { select: { id: true, nameFr: true, nameAr: true } } } satisfies Prisma.ShippingRateInclude;
type RateRow = Prisma.ShippingRateGetPayload<{ include: typeof RATE_INCLUDE }>;

/**
 * Whether a rate may be offered: active, and — for provider-synchronised
 * rates only — synchronised within the CURRENT freshness setting, so a
 * change of the setting applies at once. Manual and file rates never expire.
 */
export const isRateFresh = (rate: Pick<ShippingRate, 'source' | 'syncedAt'>, now: Date, maxAgeHours: number): boolean =>
  rate.source !== 'api_sync' || (rate.syncedAt !== null && rate.syncedAt.getTime() > now.getTime() - maxAgeHours * MS_PER_HOUR);

const money = (value: Prisma.Decimal | null): string | null => value?.toFixed(MONEY_DECIMALS) ?? null;

/** The narrowest weight band that holds the parcel, else the default band (no limit). */
const bestBand = <T extends Pick<ShippingRate, 'maxWeightGrams'>>(candidates: readonly T[], weightGrams: number): T | null =>
  candidates
    .filter((rate) => rate.maxWeightGrams !== null && rate.maxWeightGrams >= weightGrams)
    .toSorted((a, b) => (a.maxWeightGrams ?? 0) - (b.maxWeightGrams ?? 0))[0] ??
  candidates.find((rate) => rate.maxWeightGrams === null) ??
  null;

/**
 * A connection's rates: entered by hand (editable), or supplied by the
 * provider (API sync, official file: read-only, replaced by the next sync or
 * import). Never invented: a destination without a usable rate is simply
 * not offered.
 */
@Injectable()
export class ShippingRatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly contexts: ConnectionContextFactory,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  async list(connectionId: string): Promise<ShippingRateView[]> {
    await this.contexts.load(connectionId);
    const [rows, shipping] = await Promise.all([
      this.prisma.shippingRate.findMany({ where: { accountId: connectionId }, include: RATE_INCLUDE, orderBy: [{ wilayaId: 'asc' }, { deliveryMode: 'asc' }, { maxWeightGrams: 'asc' }] }),
      this.settings.get('shipping'),
    ]);
    const now = new Date();
    return rows.map((row) => this.view(row, now, shipping.rateMaxAgeHours));
  }

  async create(connectionId: string, input: RateInput, actor: AuditActor): Promise<ShippingRateView> {
    const connection = await this.contexts.load(connectionId);
    if (connection.status === 'disconnected') throw new ConflictException({ message: 'A disconnected connection cannot be changed', code: 'connection_disconnected' });
    if (!connection.enabledModes.includes(input.deliveryMode)) throw this.invalid({ deliveryMode: 'This delivery method is not enabled on the connection' });
    if (!(await this.prisma.wilaya.findUnique({ where: { id: input.wilayaId }, select: { id: true } }))) throw this.invalid({ wilayaId: 'Unknown wilaya' });
    const created = await this.saving(() =>
      this.prisma.$transaction(async (tx) => {
        const row = await tx.shippingRate.create({
          data: {
            providerId: connection.providerId,
            accountId: connectionId,
            wilayaId: input.wilayaId,
            deliveryMode: input.deliveryMode,
            maxWeightGrams: input.maxWeightGrams ?? null,
            customerFee: input.customerFee,
            carrierCost: input.carrierCost,
            returnCost: input.returnCost ?? null,
            extraPerKg: input.extraPerKg ?? null,
            source: 'manual',
          },
          include: RATE_INCLUDE,
        });
        await this.record(tx, actor, connectionId, undefined, this.auditOf(row));
        return row;
      }),
    );
    return this.view(created, new Date(), 0);
  }

  async update(rateId: string, change: RateChange, actor: AuditActor): Promise<ShippingRateView> {
    const current = await this.prisma.shippingRate.findUnique({ where: { id: rateId }, include: RATE_INCLUDE });
    if (!current) throw new NotFoundException({ message: 'Rate not found', code: 'rate_not_found' });
    if (current.source !== 'manual') throw new ConflictException({ message: 'Rates supplied by the provider are replaced by its next sync or file import, not edited', code: 'read_only_rate' });
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.shippingRate.update({ where: { id: rateId }, data: change, include: RATE_INCLUDE });
      await this.record(tx, actor, current.accountId ?? current.providerId, this.auditOf(current), this.auditOf(row));
      return row;
    });
    return this.view(updated, new Date(), 0);
  }

  /** The rate checkout may charge for this destination, method and weight, or null when none is usable. */
  async usableRate(query: RateQuery): Promise<ShippingRate | null> {
    const { rateMaxAgeHours } = await this.settings.get('shipping');
    const candidates = await this.prisma.shippingRate.findMany({
      where: { accountId: query.connectionId, wilayaId: query.wilayaId, deliveryMode: query.deliveryMode, isActive: true },
    });
    return bestBand(
      candidates.filter((rate) => isRateFresh(rate, query.now, rateMaxAgeHours)),
      query.weightGrams,
    );
  }

  private view(row: RateRow, now: Date, maxAgeHours: number): ShippingRateView {
    return {
      id: row.id,
      wilaya: row.wilaya,
      deliveryMode: row.deliveryMode as DeliveryMode,
      maxWeightGrams: row.maxWeightGrams,
      customerFee: row.customerFee.toFixed(MONEY_DECIMALS),
      carrierCost: row.carrierCost.toFixed(MONEY_DECIMALS),
      returnCost: money(row.returnCost),
      extraPerKg: money(row.extraPerKg),
      source: row.source as RateSource,
      isActive: row.isActive,
      syncedAt: row.syncedAt?.toISOString() ?? null,
      fresh: isRateFresh(row, now, maxAgeHours),
    };
  }

  private auditOf(row: RateRow): Record<string, unknown> {
    return { rateId: row.id, wilayaId: row.wilayaId, deliveryMode: row.deliveryMode, maxWeightGrams: row.maxWeightGrams, customerFee: money(row.customerFee), carrierCost: money(row.carrierCost), isActive: row.isActive };
  }

  private async record(tx: Prisma.TransactionClient, actor: AuditActor, entityId: string, before: Record<string, unknown> | undefined, after: Record<string, unknown>): Promise<void> {
    await this.audit.record({ ...actor, action: 'shipping.rate_changed', entityType: 'shipping_connection', entityId, before, after }, tx);
  }

  private invalid(fields: Record<string, string>): BadRequestException {
    return new BadRequestException({ message: 'Some values are invalid', code: 'invalid_rate', fields });
  }

  private async saving<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === UNIQUE_VIOLATION) {
        throw new ConflictException({ message: 'A rate already exists for this wilaya, method and weight band', code: 'rate_exists' });
      }
      throw error;
    }
  }
}
