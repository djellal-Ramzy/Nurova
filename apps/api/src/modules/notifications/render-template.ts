import { renderLayout, type RenderedEmail } from '../email/templates/render.js';
import type { NotificationLocale, TemplateVariable } from './default-templates.js';

export type TemplateValues = Partial<Record<TemplateVariable, string>>;

const ORDER_LINK_LABEL: Readonly<Record<NotificationLocale, string>> = { ar: 'عرض طلبي', fr: 'Voir ma commande', en: 'View my order' };

// A {{variable}} placeholder. Matches "{{order_number}}" and "{{ total }}"; rejects "{order_number}" and "{{}}".
// https://regex101.com/?flavor=javascript&flags=g&regex=%5C%7B%5C%7B%5Cs*(%5Ba-z_%5D%2B)%5Cs*%5C%7D%5C%7D&testString=%7B%7Border_number%7D%7D%20%7B%7B%20total%20%7D%7D%20%7Border_number%7D%20%7B%7B%7D%7D
const PLACEHOLDER = /\{\{\s*([a-z_]+)\s*\}\}/g;

// Spaces left before a full stop or comma by an empty variable. Matches " ." in "suivi : ." and " ،"; rejects "a.b".
// The French space before ":" or "!" (typography) is not touched.
// https://regex101.com/?flavor=javascript&flags=g&regex=%5Cs%2B(%5B.%2C%D8%8C%5D)&testString=suivi%20%3A%20.%0Aa%20%D8%8C%0Aa.b%0Aconfiance%20!
const SPACE_BEFORE_PUNCTUATION = /\s+([.,،])/g;

const valueOf = (values: TemplateValues, name: string): string => Object.entries(values).find(([key]) => key === name)?.[1] ?? '';

/** Fills {{variables}}; an unknown or missing one becomes empty rather than leaking the placeholder. */
export const fillTemplate = (template: string, values: TemplateValues): string =>
  template.replace(PLACEHOLDER, (_match, name: string) => valueOf(values, name)).replace(SPACE_BEFORE_PUNCTUATION, '$1').trim();

/** An order e-mail: the template's text as the message, a button to the order page, Arabic right to left. */
export const renderOrderEmail = (locale: NotificationLocale, subjectTemplate: string, bodyTemplate: string, values: TemplateValues): RenderedEmail => {
  const subject = fillTemplate(subjectTemplate, values);
  const paragraphs = fillTemplate(bodyTemplate, values).split('\n').filter((line) => line.trim().length > 0);
  const action = values.order_url ? { label: ORDER_LINK_LABEL[locale], link: values.order_url } : null;
  return renderLayout(locale, { subject, heading: subject, paragraphs, action });
};
