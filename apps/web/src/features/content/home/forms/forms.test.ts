import { SECTION_KINDS, sectionConfigSchemas } from '@nuvora/validation';
import { describe, expect, test } from 'vitest';
import { ar } from '@/i18n/dictionaries/ar';
import { en } from '@/i18n/dictionaries/en';
import { fr } from '@/i18n/dictionaries/fr';
import { defaultSections } from '../default-sections';
import { emptyConfig, issuesToFieldErrors, toConfig, toDraft, validateDraft } from './section-draft';

const copy = en.admin.content.forms;
const DEFAULTS = defaultSections({ ar, fr, en });
const MIN_ITEMS = 2;

describe('issuesToFieldErrors', () => {
  test("issuesToFieldErrors maps 'items.1.title.ar' to the right field", () => {
    const errors = issuesToFieldErrors([{ path: 'items.1.title.ar', code: 'too_small', origin: 'string' }], copy);
    expect(errors).toEqual({ 'items.1.title.ar': copy.required });
  });

  test('an API issue without a code still lands on its field', () => {
    expect(issuesToFieldErrors([{ path: 'primaryCta.href', message: 'Invalid string' }], copy)).toEqual({
      'primaryCta.href': copy.invalid,
    });
  });

  test('a too short list and an unsafe link get their own messages', () => {
    const errors = issuesToFieldErrors(
      [
        { path: 'items', code: 'too_small', origin: 'array', minimum: MIN_ITEMS },
        { path: 'cta.href', code: 'invalid_format' },
      ],
      copy,
    );
    expect(errors.items).toBe(copy.tooFewItems.replace('{min}', String(MIN_ITEMS)));
    expect(errors['cta.href']).toBe(copy.hrefInvalid);
  });
});

describe('emptyConfig', () => {
  test.each(SECTION_KINDS)('emptyConfig(%s) produces a value each form can render', (kind) => {
    const draft = emptyConfig(kind);
    expect(draft).toBeTypeOf('object');
    expect(toDraft(kind, toConfig(kind, draft))).toEqual(draft);
  });

  test('an empty draft only fails on fields the owner must fill', () => {
    const errors = validateDraft('categories', emptyConfig('categories'), copy);
    expect(Object.keys(errors)).toEqual(['title.ar']);
  });
});

describe('draft round trip', () => {
  test.each(DEFAULTS.map((section) => [section.kind, section.config] as const))(
    'the built-in %s section survives toDraft → toConfig',
    (kind, config) => {
      const draft = toDraft(kind, config);
      expect(validateDraft(kind, draft, copy)).toEqual({});
      expect(sectionConfigSchemas[kind].parse(toConfig(kind, draft))).toEqual(sectionConfigSchemas[kind].parse(config));
    },
  );

  test('empty optional parts are dropped, not sent as blanks', () => {
    const draft = toDraft('hero', DEFAULTS[0]?.config);
    const config = toConfig('hero', { ...draft, secondaryCta: emptyConfig('hero').secondaryCta }) as Record<string, unknown>;
    expect(config).not.toHaveProperty('secondaryCta');
    expect(config).not.toHaveProperty('eyebrow');
    expect(config).not.toHaveProperty('image');
  });
});
