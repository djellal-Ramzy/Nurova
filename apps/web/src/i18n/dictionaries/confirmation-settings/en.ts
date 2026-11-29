/** Back-office confirmation settings copy (English). The other languages must match this shape. */
export const confirmationSettingsEn = {
  nav: 'Order confirmation',
  title: 'Order confirmation',
  lead: 'How orders are confirmed before they are prepared: staff phone calls, an optional code sent to the customer’s phone, and automatic confirmation for orders that qualify. These are three separate settings.',
  save: 'Save',
  saved: 'Settings saved',
  lastSaved: 'Last saved {date}',
  defaults: 'Default values (never changed)',
  invalidNumber: 'Enter a whole number between {min} and {max}',
  invalidAmount: 'Enter an amount between {min} and {max} DZD with two decimals, like 15000.00',
  confirmation: {
    title: 'Staff confirmation',
    lead: 'The call queue gives each agent one order at a time. Orders nobody manages to confirm are cancelled as unreachable.',
    fields: {
      expiryHours: { label: 'Cancel unconfirmed orders after (hours)', hint: 'Only orders still awaiting confirmation, with no callback planned later. Confirmed orders never expire.' },
      maxCallAttempts: { label: 'Unanswered calls before cancelling', hint: '“No answer” and “wrong number” outcomes count. Reaching this number cancels the order as unreachable.' },
      callLockMinutes: { label: 'Time an agent keeps an order (minutes)', hint: 'After this, another agent may take the order from the queue.' },
      callbackReminderMinutes: { label: 'Bring callbacks back early (minutes)', hint: 'A scheduled callback comes back to the top of the queue this long before its time.' },
    },
  },
  phone_verification: {
    title: 'Phone verification',
    lead: 'A one-time code sent by SMS or WhatsApp. A correct code marks the phone as verified; it never confirms the order on its own.',
    noProvider: 'No SMS or WhatsApp provider is connected and enabled yet, so phone verification stays off and no code is ever sent.',
    fields: {
      mode: { label: 'Mode', hint: '“Optional” lets customers ask for a code from their order page. “Risky orders” also sends one automatically when the order’s risk reaches the threshold.' },
      riskThreshold: { label: 'Risk threshold', hint: 'Used by “Risky orders” mode.' },
      codeTtlMinutes: { label: 'Code valid for (minutes)', hint: '' },
      maxAttempts: { label: 'Wrong codes allowed', hint: 'After this many, verification locks for the order and staff confirm it by phone.' },
      resendSeconds: { label: 'Wait before a new code (seconds)', hint: '' },
      maxSendsPerOrder: { label: 'Codes per order', hint: '' },
      maxSendsPerPhonePerDay: { label: 'Codes per phone number per day', hint: 'Over all orders placed with that number.' },
    },
    options: {
      mode: { off: 'Off', optional: 'Optional', required_for_risk: 'Risky orders' },
      riskThreshold: { medium: 'Medium risk and above', high: 'High risk only' },
    },
  },
  auto_confirmation: {
    title: 'Automatic confirmation',
    lead: 'Confirms an order without a call only when every condition below holds. It never cancels an order and never releases an order held for review.',
    fields: {
      enabled: { label: 'Confirm qualifying orders automatically', hint: 'Off by default.' },
      maxTotal: { label: 'Maximum order total (DZD)', hint: '' },
      maxRiskLevel: { label: 'Highest risk allowed', hint: '' },
      minDeliveredOrders: { label: 'Delivered orders the customer needs', hint: 'Earlier orders from the same phone number that were delivered.' },
      requirePhoneVerified: { label: 'Require a verified phone', hint: 'Needs phone verification to be on.' },
    },
    options: {
      maxRiskLevel: { low: 'Low risk' },
    },
  },
};
