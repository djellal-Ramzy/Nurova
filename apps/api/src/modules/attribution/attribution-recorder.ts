import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { CheckoutConsent } from '@nuvora/contracts';
import type { Prisma } from '@nuvora/database';
import type { SanitizedAttribution, SanitizedTouch } from './attribution-sanitizer.js';

type Tx = Prisma.TransactionClient;

/** Bumped when the consent wording shown to visitors changes, so each record says what was agreed to. */
export const CONSENT_POLICY_VERSION = '2026-11';

const touchJson = (touch: SanitizedTouch): Prisma.InputJsonValue => touch as Prisma.InputJsonValue;

/**
 * Writes an order's attribution and the visitor's consent in the order's
 * own transaction (task G1): the row and the order exist together or not
 * at all. Reporting columns come from the last touch; the landing page and
 * referrer from the first (where the journey started).
 */
@Injectable()
export class AttributionRecorder {
  async record(tx: Tx, order: { orderId: string; customerId: string; ipHash: string | null }, attribution: SanitizedAttribution | null, consent: CheckoutConsent | null): Promise<void> {
    if (attribution) {
      const { firstTouch, lastTouch, browserIds } = attribution;
      await tx.orderAttribution.create({
        data: {
          orderId: order.orderId,
          firstTouch: touchJson(firstTouch),
          lastTouch: touchJson(lastTouch),
          source: lastTouch.utm_source ?? null,
          medium: lastTouch.utm_medium ?? null,
          campaign: lastTouch.utm_campaign ?? null,
          content: lastTouch.utm_content ?? null,
          fbclid: lastTouch.fbclid ?? null,
          ttclid: lastTouch.ttclid ?? null,
          gclid: lastTouch.gclid ?? null,
          fbp: browserIds.fbp,
          fbc: browserIds.fbc,
          ttp: browserIds.ttp,
          landingPath: firstTouch.landing_path ?? null,
          referrerHost: firstTouch.referrer_host ?? null,
        },
      });
    }
    if (consent) {
      await tx.consentRecord.create({
        data: {
          // Checkout has no visitor cookie: each order's consent is its own record, tied to the customer.
          visitorId: randomUUID(),
          customerId: order.customerId,
          purposes: { ads: consent.ads, marketing_messages: consent.marketing === true },
          policyVersion: CONSENT_POLICY_VERSION,
          source: 'checkout',
          ipHash: order.ipHash,
        },
      });
    }
  }
}
