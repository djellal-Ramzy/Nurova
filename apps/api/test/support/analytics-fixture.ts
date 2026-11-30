import type { PrismaService } from '../../src/database/prisma.service.js';

/**
 * Orders with exact dates for analytics tests: written straight to the
 * database (the state machine would stamp "now"), with lines, shipments,
 * attribution and calls as needed. Statuses and timestamps are kept
 * consistent by the caller.
 */

export const FIXTURE_W1 = 80;
export const FIXTURE_W2 = 79;
const WILAYA_NAMES: Readonly<Record<number, string>> = { [FIXTURE_W1]: 'Wilaya A', [FIXTURE_W2]: 'Wilaya B' };
const PHONE_SUFFIX_DIGITS = 5;

export type FixtureLine = { variantId: string | null; sku: string; quantity: number; lineTotal: string; unitCost: string | null; returnedQty?: number; title?: string };
export type FixtureShipment = { status: string; carrierCost: string | null; pickedUpAt?: string; deliveredAt?: string; returnedAt?: string };
export type FixtureCall = { agentId: string | null; outcome: string; attemptNo: number; at: string };
export type FixtureOrder = {
  createdAt: string;
  status: string;
  total: string;
  wilayaId?: number;
  confirmationStatus?: string;
  callbackAt?: string;
  confirmedAt?: string;
  shippedAt?: string;
  deliveredAt?: string;
  returnedAt?: string;
  lines?: FixtureLine[];
  shipments?: FixtureShipment[];
  calls?: FixtureCall[];
  source?: { utm_source: string; utm_campaign: string };
};

const at = (value: string | undefined): Date | null => (value ? new Date(value) : null);

export const createAnalyticsFixture = (prisma: PrismaService, prefix: string) => {
  let sequence = 0;

  const wilayas = async (): Promise<void> => {
    await Promise.all(
      [FIXTURE_W1, FIXTURE_W2].map((id) => prisma.wilaya.upsert({ where: { id }, update: {}, create: { id, code: String(id), nameFr: WILAYA_NAMES[id] ?? '', nameAr: 'ولاية' } })),
    );
  };

  const cleanWilayas = async (): Promise<void> => {
    await prisma.commune.deleteMany({ where: { wilayaId: { in: [FIXTURE_W1, FIXTURE_W2] } } });
    await prisma.wilaya.deleteMany({ where: { id: { in: [FIXTURE_W1, FIXTURE_W2] } } });
  };

  const order = async (spec: FixtureOrder): Promise<string> => {
    sequence += 1;
    const providerId = (await prisma.deliveryProvider.findUniqueOrThrow({ where: { code: 'yalidine' } })).id;
    const customer = await prisma.customer.create({ data: { phoneE164: `+2135550${String(sequence).padStart(PHONE_SUFFIX_DIGITS, '0')}`, fullName: `Client ${sequence}` } });
    const wilayaId = spec.wilayaId ?? FIXTURE_W1;
    const created = await prisma.order.create({
      data: {
        orderNumber: `${prefix}-${sequence}`,
        customerId: customer.id,
        shippingFullName: customer.fullName,
        shippingPhoneE164: customer.phoneE164,
        wilayaId,
        wilayaName: WILAYA_NAMES[wilayaId] ?? '',
        subtotal: spec.total,
        total: spec.total,
        codAmount: spec.total,
        status: spec.status,
        ...(spec.confirmationStatus ? { confirmationStatus: spec.confirmationStatus } : {}),
        callbackAt: at(spec.callbackAt),
        createdAt: new Date(spec.createdAt),
        confirmedAt: at(spec.confirmedAt),
        shippedAt: at(spec.shippedAt),
        deliveredAt: at(spec.deliveredAt),
        returnedAt: at(spec.returnedAt),
        items: {
          create: (spec.lines ?? []).map((line) => ({
            variantId: line.variantId,
            productTitle: line.title ?? 'Chemise',
            sku: line.sku,
            quantity: line.quantity,
            unitPrice: line.lineTotal,
            listPrice: line.lineTotal,
            lineTotal: line.lineTotal,
            unitCost: line.unitCost,
            returnedQty: line.returnedQty ?? 0,
          })),
        },
      },
      select: { id: true },
    });
    await (spec.shipments ?? []).reduce(async (previous, shipment, index) => {
      await previous;
      await prisma.shipment.create({
        data: {
          orderId: created.id,
          providerId,
          status: shipment.status,
          deliveryMode: 'home',
          idempotencyKey: `shipment:${created.id}:${index + 1}`,
          carrierCost: shipment.carrierCost,
          pickedUpAt: at(shipment.pickedUpAt),
          deliveredAt: at(shipment.deliveredAt),
          returnedAt: at(shipment.returnedAt),
        },
      });
    }, Promise.resolve());
    if (spec.calls?.length) {
      await prisma.verificationAttempt.createMany({
        data: spec.calls.map((call) => ({ orderId: created.id, agentId: call.agentId, channel: 'call', outcome: call.outcome, attemptNo: call.attemptNo, createdAt: new Date(call.at) })),
      });
    }
    if (spec.source) {
      await prisma.orderAttribution.create({ data: { orderId: created.id, firstTouch: spec.source, lastTouch: spec.source, source: spec.source.utm_source, campaign: spec.source.utm_campaign } });
    }
    return created.id;
  };

  return { order, wilayas, cleanWilayas };
};
