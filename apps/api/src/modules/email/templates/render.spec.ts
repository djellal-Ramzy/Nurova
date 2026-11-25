import { renderEmail, resolveEmailLocale } from './render.js';

const LINK = 'https://shop.test/ar/account/verify?token=abc123';

describe('renderEmail', () => {
  it('renders Arabic right-to-left', () => {
    const { html } = renderEmail('verify_email', 'ar', { link: LINK });
    expect(html).toContain('dir="rtl"');
    expect(html).toContain('lang="ar"');
  });

  it.each(['fr', 'en'] as const)('renders %s left-to-right', (locale) => {
    const { html } = renderEmail('verify_email', locale, { link: LINK });
    expect(html).toContain('dir="ltr"');
    expect(html).toContain(`lang="${locale}"`);
  });

  it('falls back to Arabic for an unsupported locale', () => {
    expect(resolveEmailLocale('de')).toBe('ar');
    expect(resolveEmailLocale('fr')).toBe('fr');
    expect(resolveEmailLocale('EN')).toBe('en');
  });

  it('puts the link in both parts', () => {
    const { html, text } = renderEmail('reset_password', 'en', { link: LINK });
    expect(text).toContain(LINK);
    expect(html).toContain(`href="${LINK}"`);
  });

  it('escapes interpolated values in the HTML part', () => {
    const { html } = renderEmail('reset_password', 'en', { link: 'https://shop.test/?a="><script>' });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&quot;&gt;&lt;script&gt;');
  });

  it('has a subject in every locale for every kind', () => {
    const kinds = ['verify_email', 'reset_password', 'welcome', 'password_changed', 'registration_attempt'] as const;
    const subjects = kinds.flatMap((kind) =>
      (['ar', 'fr', 'en'] as const).map((locale) => renderEmail(kind, locale, { link: LINK }).subject),
    );
    expect(subjects.every((subject) => subject.length > 0)).toBe(true);
  });
});
