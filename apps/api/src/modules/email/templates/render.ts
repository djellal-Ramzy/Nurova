import { EMAIL_COPY, EMAIL_LOCALES, type EmailKind, type EmailLocale } from './messages.js';

export type RenderedEmail = { subject: string; html: string; text: string };
export type EmailParams = { link?: string };

const RTL_LOCALES: ReadonlySet<EmailLocale> = new Set(['ar']);
/** Arabic is the store's first language and the fallback for anything unknown. */
const FALLBACK_LOCALE: EmailLocale = 'ar';
const BRAND = 'NUVORA';

export const resolveEmailLocale = (locale: string): EmailLocale =>
  EMAIL_LOCALES.find((candidate) => candidate === locale.toLowerCase()) ?? FALLBACK_LOCALE;

const HTML_ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

// Characters with a meaning in HTML. Matches each of & < > " '; rejects plain letters.
// https://regex101.com/?flavor=javascript&flags=g&regex=%5B%26%3C%3E%22%27%5D&testString=a%20%26%20b%20%3C%3E%20%22q%22%20%27s%27
const HTML_SPECIAL = /[&<>"']/g;

const escapeHtml = (value: string): string => value.replace(HTML_SPECIAL, (character) => HTML_ESCAPES[character] ?? character);

const button = (label: string, link: string, dir: string): string =>
  `<p style="margin:24px 0;text-align:${dir === 'rtl' ? 'right' : 'left'}"><a href="${escapeHtml(link)}" style="display:inline-block;background:#111827;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">${escapeHtml(label)}</a></p>
<p style="font-size:12px;color:#6b7280;word-break:break-all">${escapeHtml(link)}</p>`;

/**
 * One message in one language: a minimal, inline-styled HTML layout (mail
 * clients ignore <style> blocks) and a plain-text twin. Every interpolated
 * value is escaped.
 */
export const renderEmail = (kind: EmailKind, localeInput: string, params: EmailParams): RenderedEmail => {
  const locale = resolveEmailLocale(localeInput);
  const copy = EMAIL_COPY[kind][locale];
  const dir = RTL_LOCALES.has(locale) ? 'rtl' : 'ltr';
  const action = copy.action && params.link ? button(copy.action, params.link, dir) : '';
  const paragraphs = copy.paragraphs.map((paragraph) => `<p style="margin:0 0 12px">${escapeHtml(paragraph)}</p>`).join('\n');

  const html = `<!doctype html>
<html lang="${locale}" dir="${dir}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(copy.subject)}</title></head>
<body style="margin:0;background:#f3f4f6;font-family:Tahoma,Arial,sans-serif;color:#111827">
<div dir="${dir}" style="max-width:560px;margin:0 auto;padding:32px 24px;background:#ffffff;line-height:1.6">
<p style="font-size:20px;font-weight:700;letter-spacing:2px;margin:0 0 24px">${BRAND}</p>
<h1 style="font-size:20px;margin:0 0 16px">${escapeHtml(copy.heading)}</h1>
${paragraphs}
${action}
</div>
</body>
</html>`;

  const text = [BRAND, '', copy.heading, '', ...copy.paragraphs, ...(params.link ? ['', params.link] : [])].join('\n');
  return { subject: copy.subject, html, text };
};
