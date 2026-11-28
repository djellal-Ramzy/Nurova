import type { NotificationChannel } from './channels/channel-transport.js';

/** Customer events the order lifecycle emits (OrderEvent), plus order.placed from creation. */
export const ORDER_NOTIFICATION_EVENTS = [
  'order.placed',
  'order.confirmed',
  'order.cancelled',
  'shipment.shipped',
  'shipment.out_for_delivery',
  'order.delivered',
  'shipment.failed',
  'order.returned',
] as const;
export type OrderNotificationEvent = (typeof ORDER_NOTIFICATION_EVENTS)[number];

export const NOTIFICATION_LOCALES = ['ar', 'fr', 'en'] as const;
export type NotificationLocale = (typeof NOTIFICATION_LOCALES)[number];
/** Arabic is the store's first language and the fallback when a template is missing. */
export const FALLBACK_NOTIFICATION_LOCALE: NotificationLocale = 'ar';

/** Variables a template may use; each is filled (and HTML-escaped in e-mails) when rendering. */
export const TEMPLATE_VARIABLES = ['order_number', 'total', 'order_url', 'carrier', 'tracking_number', 'tracking_url', 'customer_name'] as const;
export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number];

type Copy = { subject: string; text: string };

/**
 * The store's default wording. Stored in notification_templates on first use
 * (missing rows only), so the merchant can edit them later without a deploy.
 * SMS and WhatsApp use `text`; e-mail adds the subject and a link to the order.
 */
const COPY: Readonly<Record<OrderNotificationEvent, Record<NotificationLocale, Copy>>> = {
  'order.placed': {
    ar: { subject: 'استلمنا طلبك {{order_number}}', text: 'شكرًا {{customer_name}}، استلمنا طلبك {{order_number}} بمبلغ {{total}}. سنتصل بك قريبًا لتأكيده.' },
    fr: { subject: 'Nous avons reçu votre commande {{order_number}}', text: 'Merci {{customer_name}}, nous avons reçu votre commande {{order_number}} ({{total}}). Nous vous appelons bientôt pour la confirmer.' },
    en: { subject: 'We received your order {{order_number}}', text: 'Thank you {{customer_name}}, we received your order {{order_number}} ({{total}}). We will call you shortly to confirm it.' },
  },
  'order.confirmed': {
    ar: { subject: 'تم تأكيد طلبك {{order_number}}', text: 'تم تأكيد طلبك {{order_number}}. نجهّزه الآن للشحن.' },
    fr: { subject: 'Votre commande {{order_number}} est confirmée', text: 'Votre commande {{order_number}} est confirmée. Nous la préparons pour l’expédition.' },
    en: { subject: 'Your order {{order_number}} is confirmed', text: 'Your order {{order_number}} is confirmed. We are preparing it for shipping.' },
  },
  'order.cancelled': {
    ar: { subject: 'تم إلغاء طلبك {{order_number}}', text: 'تم إلغاء طلبك {{order_number}}. إن كان ذلك خطأً، تواصل معنا.' },
    fr: { subject: 'Votre commande {{order_number}} est annulée', text: 'Votre commande {{order_number}} est annulée. S’il s’agit d’une erreur, contactez-nous.' },
    en: { subject: 'Your order {{order_number}} is cancelled', text: 'Your order {{order_number}} is cancelled. If this is a mistake, contact us.' },
  },
  'shipment.shipped': {
    ar: { subject: 'طلبك {{order_number}} في الطريق', text: 'سُلِّم طلبك {{order_number}} إلى {{carrier}}. رقم التتبع: {{tracking_number}}.' },
    fr: { subject: 'Votre commande {{order_number}} est expédiée', text: 'Votre commande {{order_number}} a été remise à {{carrier}}. Numéro de suivi : {{tracking_number}}.' },
    en: { subject: 'Your order {{order_number}} has shipped', text: 'Your order {{order_number}} was handed to {{carrier}}. Tracking number: {{tracking_number}}.' },
  },
  'shipment.out_for_delivery': {
    ar: { subject: 'طلبك {{order_number}} يصلك اليوم', text: 'طلبك {{order_number}} مع عامل التوصيل. جهّز {{total}} نقدًا.' },
    fr: { subject: 'Votre commande {{order_number}} arrive aujourd’hui', text: 'Votre commande {{order_number}} est en cours de livraison. Préparez {{total}} en espèces.' },
    en: { subject: 'Your order {{order_number}} arrives today', text: 'Your order {{order_number}} is out for delivery. Please have {{total}} in cash ready.' },
  },
  'order.delivered': {
    ar: { subject: 'تم تسليم طلبك {{order_number}}', text: 'تم تسليم طلبك {{order_number}}. شكرًا لثقتك!' },
    fr: { subject: 'Votre commande {{order_number}} est livrée', text: 'Votre commande {{order_number}} est livrée. Merci de votre confiance !' },
    en: { subject: 'Your order {{order_number}} is delivered', text: 'Your order {{order_number}} is delivered. Thank you for your trust!' },
  },
  'shipment.failed': {
    ar: { subject: 'تعذّر تسليم طلبك {{order_number}}', text: 'تعذّر تسليم طلبك {{order_number}} اليوم. سيتصل بك عامل التوصيل أو تواصل معنا.' },
    fr: { subject: 'Livraison de {{order_number}} non aboutie', text: 'La livraison de votre commande {{order_number}} n’a pas pu aboutir aujourd’hui. Le livreur vous rappellera, ou contactez-nous.' },
    en: { subject: 'Delivery of {{order_number}} did not succeed', text: 'We could not deliver your order {{order_number}} today. The courier will call you again, or contact us.' },
  },
  'order.returned': {
    ar: { subject: 'عاد طلبك {{order_number}} إلى المتجر', text: 'عاد طلبك {{order_number}} إلى المتجر. تواصل معنا لأي استفسار.' },
    fr: { subject: 'Votre commande {{order_number}} nous est revenue', text: 'Votre commande {{order_number}} est revenue à la boutique. Contactez-nous pour toute question.' },
    en: { subject: 'Your order {{order_number}} came back to us', text: 'Your order {{order_number}} came back to the store. Contact us with any question.' },
  },
};

export type DefaultTemplate = { eventKey: string; channel: NotificationChannel; locale: NotificationLocale; subject: string | null; body: string; category: 'transactional' };

export const DEFAULT_NOTIFICATION_TEMPLATES: readonly DefaultTemplate[] = ORDER_NOTIFICATION_EVENTS.flatMap((eventKey) =>
  NOTIFICATION_LOCALES.flatMap((locale) => {
    const { subject, text } = COPY[eventKey][locale];
    return [
      { eventKey, channel: 'email' as const, locale, subject, body: text, category: 'transactional' as const },
      { eventKey, channel: 'sms' as const, locale, subject: null, body: text, category: 'transactional' as const },
      { eventKey, channel: 'whatsapp' as const, locale, subject: null, body: text, category: 'transactional' as const },
    ];
  }),
);

/** Every order event on every channel; SMS and WhatsApp are skipped (skipped_no_provider) until a provider is enabled. */
export const DEFAULT_NOTIFICATION_RULES: readonly { eventKey: string; channel: NotificationChannel }[] = ORDER_NOTIFICATION_EVENTS.flatMap((eventKey) =>
  (['email', 'sms', 'whatsapp'] as const).map((channel) => ({ eventKey, channel })),
);
