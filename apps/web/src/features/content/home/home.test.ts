import type { AdminSection, ContentCampaignOption, ContentCategoryOption } from '@nuvora/contracts';
import { parseSectionConfig } from '@nuvora/validation';
import { describe, expect, test } from 'vitest';
import { ar } from '@/i18n/dictionaries/ar';
import { en } from '@/i18n/dictionaries/en';
import { fr } from '@/i18n/dictionaries/fr';
import { defaultSections, withCatalogTiles } from './default-sections';
import { sectionHeadline, sectionStatus } from './section-status';

const DICTIONARIES = { ar, fr, en } as const;

const section = (overrides: Partial<AdminSection> = {}): AdminSection => ({
  id: 's1',
  kind: 'steps',
  config: { title: { ar: 'كيف نعمل' } },
  imageUrls: {},
  position: 0,
  isActive: true,
  startsAt: null,
  endsAt: null,
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...overrides,
});

const START = '2026-12-10T10:00:00.000Z';
const END = '2026-12-20T10:00:00.000Z';
const ONE_MINUTE_MS = 60_000;
const at = (iso: string, offsetMs = 0): Date => new Date(new Date(iso).getTime() + offsetMs);

describe('defaultSections', () => {
  test('defaultSections passes parseSectionConfig for every kind', () => {
    const issues = defaultSections(DICTIONARIES).flatMap(({ kind, config }) => {
      const parsed = parseSectionConfig(kind, config);
      return parsed.ok ? [] : parsed.issues.map((issue) => `${kind}: ${issue.path} ${issue.message}`);
    });
    expect(issues).toEqual([]);
  });

  test("defaultSections has 7 sections in today's order", () => {
    expect(defaultSections(DICTIONARIES).map((entry) => entry.kind)).toEqual([
      'hero',
      'collections',
      'categories',
      'new_arrivals',
      'steps',
      'promises',
      'help_cta',
    ]);
  });

  test('texts come from each dictionary and the hero links to the steps anchor', () => {
    const hero = defaultSections(DICTIONARIES)[0]?.config as {
      title: Record<string, string>;
      secondaryCta: { href: string };
    };
    expect(hero.title).toEqual({ ar: ar.home.heroTitle, fr: fr.home.heroTitle, en: en.home.heroTitle });
    expect(hero.secondaryCta.href).toBe('#how-it-works');
  });
});

describe('withCatalogTiles', () => {
  const name = { ar: 'ملابس', fr: null, en: null };
  const uuid = (n: number): string => `0190c0de-0000-7000-8000-${String(n).padStart(12, '0')}`;
  const option = (id: string, depth: number, isActive = true): ContentCategoryOption => ({ id, depth, slug: null, name, isActive, imageUrl: null });

  test('puts up to three visible top-level categories before the whole-shop tile', () => {
    const categories = [1, 2, 3, 4, 5, 6].map((n) => option(uuid(n), n === 2 ? 1 : 0, n !== 3));
    const collections = withCatalogTiles(defaultSections(DICTIONARIES), categories).find((entry) => entry.kind === 'collections');
    const items = (collections?.config as { items: Array<{ category?: string; href?: string }> }).items;
    expect(items.map((item) => item.category ?? item.href)).toEqual([uuid(1), uuid(4), uuid(5), '/shop']);
    expect(parseSectionConfig('collections', collections?.config).ok).toBe(true);
  });

  test('keeps only the whole-shop tile while the catalogue is empty', () => {
    const collections = withCatalogTiles(defaultSections(DICTIONARIES), []).find((entry) => entry.kind === 'collections');
    expect((collections?.config as { items: unknown[] }).items).toHaveLength(1);
  });
});

describe('sectionStatus', () => {
  test('sectionStatus covers live/hidden/scheduled/ended at boundaries', () => {
    const scheduled = section({ startsAt: START, endsAt: END });
    expect(sectionStatus(section(), at(START))).toBe('live');
    expect(sectionStatus(section({ isActive: false }), at(START))).toBe('hidden');
    expect(sectionStatus(scheduled, at(START, -ONE_MINUTE_MS))).toBe('scheduled');
    expect(sectionStatus(scheduled, at(START))).toBe('live');
    expect(sectionStatus(scheduled, at(END, -ONE_MINUTE_MS))).toBe('live');
    expect(sectionStatus(scheduled, at(END))).toBe('ended');
  });

  test('a hidden section stays hidden whatever its schedule', () => {
    expect(sectionStatus(section({ isActive: false, startsAt: START }), at(START, -ONE_MINUTE_MS))).toBe('hidden');
  });
});

describe('sectionHeadline', () => {
  test('uses the Arabic title', () => {
    expect(sectionHeadline(section())).toBe('كيف نعمل');
  });

  test('is empty when the config has no title', () => {
    expect(sectionHeadline(section({ config: null }))).toBe('');
  });

  describe('a campaign spotlight', () => {
    const CAMPAIGN_ID = '0190c0de-0000-7000-8000-000000000001';
    const SPOTLIGHT_COUNT = 5;
    const campaign: ContentCampaignOption = { id: CAMPAIGN_ID, name: "Soldes d'hiver", slug: 'winter', status: 'live', startsAt: null, endsAt: END };
    const spotlight = (title?: Record<string, string>): AdminSection =>
      section({ kind: 'campaign_spotlight', config: { campaignId: CAMPAIGN_ID, count: SPOTLIGHT_COUNT, ...(title ? { title } : {}) } });

    test('falls back to the campaign name when it has no title of its own', () => {
      expect(sectionHeadline(spotlight(), [campaign])).toBe("Soldes d'hiver");
    });

    test('prefers its own Arabic title over the campaign name', () => {
      expect(sectionHeadline(spotlight({ ar: 'عروض الشتاء' }), [campaign])).toBe('عروض الشتاء');
    });

    test('is empty while the campaigns are not loaded or the campaign is unknown', () => {
      expect(sectionHeadline(spotlight())).toBe('');
      expect(sectionHeadline(spotlight(), [{ ...campaign, id: 'other' }])).toBe('');
    });
  });
});
