import { describe, expect, it } from 'vitest';
import { imagePublicIds, parseSectionConfig } from '@nuvora/validation';

const cta = { label: { ar: 'تسوق' }, href: '/shop' };
const hero = { title: { ar: 'عنوان' }, lead: { ar: 'نص' }, primaryCta: cta };
const stepItem = { title: { ar: 'خطوة' }, body: { ar: 'وصف' } };
const collectionItem = { label: { ar: 'مجموعة' }, href: '/shop' };

const heroWithHref = (href: string) => ({ ...hero, primaryCta: { label: { ar: 'تسوق' }, href } });
const repeat = <T>(item: T, count: number): T[] => Array.from({ length: count }, () => item);

describe('parseSectionConfig', () => {
  it('accepts a minimal hero', () => {
    expect(parseSectionConfig('hero', hero).ok).toBe(true);
  });

  it('rejects a hero without Arabic title', () => {
    const result = parseSectionConfig('hero', { ...hero, title: { fr: 'Titre' } });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.map((issue) => issue.path)).toContain('title.ar');
  });

  it.each(['javascript:alert(1)', '//evil.com', 'http://x.dz', 'mailto:a@b'])('rejects unsafe href %s', (href) => {
    expect(parseSectionConfig('hero', heroWithHref(href)).ok).toBe(false);
  });

  it.each(['/shop', '/shop#top', '#how-it-works', 'https://nuvora.dz/x'])('accepts safe href %s', (href) => {
    expect(parseSectionConfig('hero', heroWithHref(href)).ok).toBe(true);
  });

  it('bounds repeatable items', () => {
    expect(parseSectionConfig('steps', { title: { ar: 'ك' }, items: repeat(stepItem, 1) }).ok).toBe(false);
    expect(parseSectionConfig('steps', { title: { ar: 'ك' }, items: repeat(stepItem, 7) }).ok).toBe(false);
    expect(parseSectionConfig('steps', { title: { ar: 'ك' }, items: repeat(stepItem, 2) }).ok).toBe(true);
    expect(parseSectionConfig('collections', { title: { ar: 'ك' }, items: repeat(collectionItem, 5) }).ok).toBe(false);
    expect(parseSectionConfig('collections', { title: { ar: 'ك' }, items: repeat(collectionItem, 4) }).ok).toBe(true);
  });

  it('defaults new_arrivals count to 8', () => {
    const result = parseSectionConfig('new_arrivals', { title: { ar: 'ك' } });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.config).toMatchObject({ count: 8 });
  });

  it('rejects new_arrivals count 13', () => {
    expect(parseSectionConfig('new_arrivals', { title: { ar: 'ك' }, count: 13 }).ok).toBe(false);
  });

  it("rejects unknown kind 'custom_html'", () => {
    expect(parseSectionConfig('custom_html', {}).ok).toBe(false);
  });

  it('imagePublicIds lists banner image and mobileImage', () => {
    const image = (publicId: string) => ({ publicId, width: 800, height: 400, alt: { ar: 'صورة' } });
    const parsed = parseSectionConfig('banner', {
      title: { ar: 'ك' },
      image: image('img-1'),
      mobileImage: image('img-2'),
      tone: 'spruce',
      layout: 'split',
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(imagePublicIds(parsed.kind, parsed.config)).toEqual(['img-1', 'img-2']);
  });
});
