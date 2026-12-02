import { fillTemplate, renderOrderEmail } from './render-template.js';

describe('notification templates', () => {
  it('fills variables and drops unknown or missing ones without leaving the placeholder', () => {
    expect(fillTemplate('Commande {{order_number}} ({{ total }}).', { order_number: 'NV-2026-000123', total: '3100.00 DZD' })).toBe('Commande NV-2026-000123 (3100.00 DZD).');
    expect(fillTemplate('Numéro de suivi : {{tracking_number}}.', {})).toBe('Numéro de suivi :.');
    expect(fillTemplate('{{secret}} ok', {})).toBe('ok');
    // French keeps its space before ":" and "!".
    expect(fillTemplate('Suivi : {{tracking_number}}. Merci !', { tracking_number: 'LEO-1' })).toBe('Suivi : LEO-1. Merci !');
  });

  it('Arabic e-mail is right to left; French is left to right', () => {
    const arabic = renderOrderEmail('ar', 'استلمنا طلبك {{order_number}}', 'شكرًا {{customer_name}}', { order_number: 'NV-2026-000123', customer_name: 'أمينة', order_url: 'https://shop.test/ar/orders/NV-2026-000123' });
    expect(arabic.html).toContain('<html lang="ar" dir="rtl">');
    expect(arabic.html).toContain('عرض طلبي');
    expect(arabic.subject).toBe('استلمنا طلبك NV-2026-000123');
    expect(arabic.text).toContain('https://shop.test/ar/orders/NV-2026-000123');

    const french = renderOrderEmail('fr', 'Commande {{order_number}}', 'Merci', { order_number: 'NV-2026-000123' });
    expect(french.html).toContain('<html lang="fr" dir="ltr">');
  });

  it('escapes customer text in the HTML', () => {
    const email = renderOrderEmail('fr', 'Commande', 'Merci {{customer_name}}', { customer_name: '<script>x</script>' });
    expect(email.html).not.toContain('<script>');
    expect(email.html).toContain('&lt;script&gt;');
  });
});
