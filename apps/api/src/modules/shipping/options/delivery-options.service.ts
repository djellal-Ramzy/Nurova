import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { DELIVERY_MODES, type DeliveryMode, type DeliveryOption, type DeliveryOptionsResponse, type DeliveryOptionStopDesk, type ParcelWeightSource } from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { PrismaService } from '../../../database/prisma.service.js';
import { SettingsService } from '../../settings/settings.service.js';
import { ShippingRatesService } from '../rates/shipping-rates.service.js';

export type Destination = { wilayaId: number; communeId: number };
/** weightGrams: from the cart (pricing); absent → the store default parcel weight. subtotal: for free-shipping thresholds. */
export type Parcel = { weightGrams?: number; weightSource?: ParcelWeightSource; subtotal?: string };
export type ShippingChoice = { deliveryMode: DeliveryMode; connectionId?: string; stopDeskId?: string };

/** What an order stores about its delivery: frozen at checkout, never recomputed. */
export type ShippingQuote = {
  connectionId: string;
  providerId: string;
  providerCode: string;
  providerName: string;
  deliveryMode: DeliveryMode;
  fee: string;
  freeShipping: boolean;
  carrierCost: string;
  rateId: string;
  rateSource: string;
  rateSyncedAt: string | null;
  stopDeskId: string | null;
  weightGrams: number;
  weightSource: ParcelWeightSource;
  quotedAt: string;
};

type Rate = Prisma.ShippingRateGetPayload<object>;
type Connection = Prisma.DeliveryProviderAccountGetPayload<{ include: { provider: true } }>;
type Mapping = Pick<Prisma.ProviderLocationMappingGetPayload<object>, 'accountId' | 'providerId' | 'communeId' | 'isDeliverable' | 'supportsHome' | 'supportsStopDesk'>;
type Rule = Prisma.ShippingRuleGetPayload<object>;

/** One connection able to deliver one method to the destination, with the rate it would charge. */
type Candidate = { connection: Connection; mode: DeliveryMode; rate: Rate; stopDesks: DeliveryOptionStopDesk[]; fee: string; freeShipping: boolean; freeShippingMin: string | null };

const MONEY_DECIMALS = 2;
const CENTS_PER_DINAR = 100;
const FREE = '0.00';

const toCents = (amount: string | Prisma.Decimal): number => Math.round(Number(amount.toString()) * CENTS_PER_DINAR);

const supportsMode = (mapping: Mapping, mode: DeliveryMode): boolean => (mode === 'home' ? mapping.supportsHome : mapping.supportsStopDesk) !== false;

const ruleMatches = (rule: Rule, destination: Destination, mode: DeliveryMode, weightGrams: number): boolean =>
  (rule.wilayaId === null || rule.wilayaId === destination.wilayaId) &&
  (rule.deliveryMode === null || rule.deliveryMode === mode) &&
  (rule.minWeightGrams === null || weightGrams >= rule.minWeightGrams) &&
  (rule.maxWeightGrams === null || weightGrams <= rule.maxWeightGrams);

const unavailable = (message: string): ConflictException => new ConflictException({ message, code: 'delivery_unavailable' });

/**
 * What checkout may offer for a destination (spec §8.6), from local data
 * only — never a provider call:
 * - a connected connection, the method enabled on it;
 * - confirmed, deliverable coverage for the commune (a commune-level entry
 *   overrides its wilaya's), supporting that method;
 * - for stop desks, at least one active desk (the commune's, else the wilaya's);
 * - a usable rate (fresh, narrowest weight band) — no rate, no option.
 * Without customer choice the routing rules pick one connection per method
 * (then the default connection, then any); with it, every candidate is listed.
 */
@Injectable()
export class DeliveryOptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly rates: ShippingRatesService,
  ) {}

  async deliveryOptions(destination: Destination, parcel: Parcel): Promise<DeliveryOptionsResponse> {
    const { weightGrams, weightSource, customerSelectsProvider, offered } = await this.evaluate(destination, parcel);
    const options = offered.map((candidate) => this.toOption(candidate));
    return { destination, weightGrams, weightSource, customerSelectsProvider, available: options.length > 0, options };
  }

  /** Re-checks a choice at order time; the result is the snapshot the order keeps. */
  async quote(choice: ShippingChoice, destination: Destination, parcel: Parcel): Promise<ShippingQuote> {
    const { candidates, offered, weightGrams, weightSource, customerSelectsProvider } = await this.evaluate(destination, parcel);
    const routed = offered.find((candidate) => candidate.mode === choice.deliveryMode);
    const picked = choice.connectionId
      ? candidates.find((candidate) => candidate.mode === choice.deliveryMode && candidate.connection.id === choice.connectionId && (customerSelectsProvider || routed?.connection.id === choice.connectionId))
      : routed;
    if (!picked) throw unavailable('This delivery option is not available for this address any more');
    if (picked.mode === 'stop_desk' && !picked.stopDesks.some((stopDesk) => stopDesk.id === choice.stopDeskId)) throw unavailable('Choose one of the offered stop desks');
    return {
      connectionId: picked.connection.id,
      providerId: picked.connection.providerId,
      providerCode: picked.connection.provider.code,
      providerName: picked.connection.provider.name,
      deliveryMode: picked.mode,
      fee: picked.fee,
      freeShipping: picked.freeShipping,
      carrierCost: picked.rate.carrierCost.toFixed(MONEY_DECIMALS),
      rateId: picked.rate.id,
      rateSource: picked.rate.source,
      rateSyncedAt: picked.rate.syncedAt?.toISOString() ?? null,
      stopDeskId: picked.mode === 'stop_desk' ? (choice.stopDeskId ?? null) : null,
      weightGrams,
      weightSource,
      quotedAt: new Date().toISOString(),
    };
  }

  private async evaluate(destination: Destination, parcel: Parcel) {
    await this.checkDestination(destination);
    const shipping = await this.settings.get('shipping');
    const weightGrams = parcel.weightGrams ?? shipping.defaultParcelWeightGrams;
    const weightSource: ParcelWeightSource = parcel.weightGrams === undefined ? 'default' : (parcel.weightSource ?? 'variants');
    const [connections, mappings, rules] = await Promise.all([
      this.prisma.deliveryProviderAccount.findMany({ where: { status: 'connected', provider: { isSupported: true } }, include: { provider: true }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] }),
      this.prisma.providerLocationMapping.findMany({
        where: { wilayaId: destination.wilayaId, status: 'confirmed', OR: [{ communeId: destination.communeId }, { communeId: null }] },
        select: { accountId: true, providerId: true, communeId: true, isDeliverable: true, supportsHome: true, supportsStopDesk: true },
      }),
      this.prisma.shippingRule.findMany({ where: { isActive: true }, orderBy: { priority: 'asc' } }),
    ]);
    const now = new Date();
    const evaluated = await Promise.all(
      connections.flatMap((connection) =>
        DELIVERY_MODES.filter((mode) => connection.enabledModes.includes(mode)).map((mode) => this.candidate(connection, mode, destination, mappings, rules, { weightGrams, subtotal: parcel.subtotal, now })),
      ),
    );
    const candidates = evaluated.filter((candidate): candidate is Candidate => candidate !== null);
    const offered = shipping.customerSelectsProvider ? this.sorted(candidates) : this.routed(candidates, rules, destination, weightGrams);
    return { candidates, offered, weightGrams, weightSource, customerSelectsProvider: shipping.customerSelectsProvider };
  }

  private async candidate(
    connection: Connection,
    mode: DeliveryMode,
    destination: Destination,
    mappings: readonly Mapping[],
    rules: readonly Rule[],
    parcel: { weightGrams: number; subtotal?: string; now: Date },
  ): Promise<Candidate | null> {
    if (!this.covers(connection, mode, destination, mappings)) return null;
    const stopDesks = mode === 'stop_desk' ? await this.stopDesksFor(connection, destination) : [];
    if (mode === 'stop_desk' && stopDesks.length === 0) return null;
    const rate = await this.rates.usableRate({ connectionId: connection.id, wilayaId: destination.wilayaId, deliveryMode: mode, weightGrams: parcel.weightGrams, now: parcel.now });
    if (!rate) return null;
    const threshold = rules.find((rule) => rule.providerId === connection.providerId && rule.freeShippingMin !== null && ruleMatches(rule, destination, mode, parcel.weightGrams))?.freeShippingMin ?? null;
    const freeShipping = threshold !== null && parcel.subtotal !== undefined && toCents(parcel.subtotal) >= toCents(threshold);
    return {
      connection,
      mode,
      rate,
      stopDesks,
      fee: freeShipping ? FREE : rate.customerFee.toFixed(MONEY_DECIMALS),
      freeShipping,
      freeShippingMin: threshold?.toFixed(MONEY_DECIMALS) ?? null,
    };
  }

  /** The commune's own entry decides when there is one; otherwise the whole-wilaya entry. Nothing → not served. */
  private covers(connection: Connection, mode: DeliveryMode, destination: Destination, mappings: readonly Mapping[]): boolean {
    const own = mappings.filter((mapping) => mapping.accountId === connection.id || (mapping.accountId === null && mapping.providerId === connection.providerId));
    const entry = own.find((mapping) => mapping.communeId === destination.communeId) ?? own.find((mapping) => mapping.communeId === null);
    return entry !== undefined && entry.isDeliverable === true && supportsMode(entry, mode);
  }

  private async stopDesksFor(connection: Connection, destination: Destination): Promise<DeliveryOptionStopDesk[]> {
    const desks = await this.prisma.stopDesk.findMany({
      where: { wilayaId: destination.wilayaId, isActive: true, OR: [{ accountId: connection.id }, { accountId: null, providerId: connection.providerId }] },
      select: { id: true, name: true, address: true, communeId: true },
      orderBy: { name: 'asc' },
    });
    const inCommune = desks.filter((desk) => desk.communeId === destination.communeId);
    return inCommune.length > 0 ? inCommune : desks;
  }

  /** One connection per method: rule order, then the default connection, then the oldest. */
  private routed(candidates: readonly Candidate[], rules: readonly Rule[], destination: Destination, weightGrams: number): Candidate[] {
    return DELIVERY_MODES.flatMap((mode) => {
      const forMode = candidates.filter((candidate) => candidate.mode === mode);
      const providerOrder = rules.filter((rule) => ruleMatches(rule, destination, mode, weightGrams)).map((rule) => rule.providerId);
      const byRule = providerOrder.map((providerId) => forMode.find((candidate) => candidate.connection.providerId === providerId)).find((candidate) => candidate !== undefined);
      // Connections are loaded default first, then oldest: the fallback order.
      const chosen = byRule ?? forMode[0];
      return chosen ? [chosen] : [];
    });
  }

  private sorted(candidates: readonly Candidate[]): Candidate[] {
    return candidates.toSorted((a, b) => DELIVERY_MODES.indexOf(a.mode) - DELIVERY_MODES.indexOf(b.mode) || a.connection.provider.name.localeCompare(b.connection.provider.name));
  }

  private toOption(candidate: Candidate): DeliveryOption {
    return {
      connectionId: candidate.connection.id,
      provider: { code: candidate.connection.provider.code, name: candidate.connection.provider.name },
      deliveryMode: candidate.mode,
      fee: candidate.fee,
      freeShipping: candidate.freeShipping,
      freeShippingMin: candidate.freeShippingMin,
      stopDesks: candidate.stopDesks,
    };
  }

  private async checkDestination(destination: Destination): Promise<void> {
    const commune = await this.prisma.commune.findUnique({ where: { id: destination.communeId }, select: { wilayaId: true, isActive: true } });
    if (!commune?.isActive || commune.wilayaId !== destination.wilayaId) {
      throw new BadRequestException({ message: 'Choose a commune of the selected wilaya', code: 'invalid_destination', fields: { communeId: 'Not in this wilaya' } });
    }
  }
}
