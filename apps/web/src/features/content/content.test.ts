import { describe, expect, test } from 'vitest';
import { isPlannedModuleKey, LIVE_ADMIN_MODULES } from '@/config/capabilities';
import { LIVE_NAV } from '@/features/admin/navigation';
import { contentAr } from '@/i18n/dictionaries/content/ar';
import { contentEn } from '@/i18n/dictionaries/content/en';
import { contentFr } from '@/i18n/dictionaries/content/fr';

/** Every leaf path of a nested copy object ("home.empty.title"), sorted. */
const keyPaths = (value: unknown, prefix = ''): string[] => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return [prefix];
  return Object.entries(value)
    .flatMap(([key, child]) => keyPaths(child, prefix ? `${prefix}.${key}` : key))
    .sort();
};

describe('content module wiring', () => {
  test('content is a live admin module', () => {
    expect(isPlannedModuleKey('content')).toBe(false);
    expect(LIVE_ADMIN_MODULES).toContain('content');
    const item = LIVE_NAV.find((entry) => entry.key === 'content');
    expect(item?.path).toBe('/content');
    expect(item?.permissions).toEqual(['content.read']);
  });

  test.each([
    { name: 'ar', copy: contentAr },
    { name: 'fr', copy: contentFr },
  ])('$name content copy has the same keys as en', ({ copy }) => {
    expect(keyPaths(copy)).toEqual(keyPaths(contentEn));
  });
});
