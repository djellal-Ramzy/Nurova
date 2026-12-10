import { Prisma } from '@nuvora/database';
import { describe, expect, test } from 'vitest';
import type { PrismaService } from '../../database/prisma.service.js';
import { DiscountLookupService } from './discount-lookup.service.js';

const ENDS_AT = new Date('2026-12-31T23:00:15.000Z');
const BEFORE_END_MS = 5_000;
const AFTER_END_MS = 5_000;

const campaignRow = {
  id: 'd1',
  slug: 'eid',
  name: 'Eid',
  titleAr: 'عيد',
  titleFr: null,
  titleEn: null,
  valueType: 'percentage',
  value: new Prisma.Decimal(20),
  appliesTo: 'store',
  endsAt: ENDS_AT,
  showCountdown: true,
  categories: [],
  products: [],
};

describe('DiscountLookupService.liveCampaigns', () => {
  test('a cached campaign stops pricing the moment it ends', async () => {
    const prisma = { discount: { findMany: async () => [campaignRow] } } as unknown as PrismaService;
    const lookup = new DiscountLookupService(prisma);
    const filled = await lookup.liveCampaigns(new Date(ENDS_AT.getTime() - BEFORE_END_MS));
    expect(filled.map((rule) => rule.id)).toEqual(['d1']);
    // 23:00:10 and 23:00:20 share one cache window; after the end: the rule must not be served from the cache.
    expect(await lookup.liveCampaigns(new Date(ENDS_AT.getTime() + AFTER_END_MS))).toEqual([]);
  });
});
