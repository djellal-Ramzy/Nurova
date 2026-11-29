import type { confirmationSettingsEn } from './en';

/** Réglages de confirmation du back-office (français). */
export const confirmationSettingsFr: typeof confirmationSettingsEn = {
  nav: 'Confirmation des commandes',
  title: 'Confirmation des commandes',
  lead: 'Comment les commandes sont confirmées avant préparation : appels de l’équipe, code facultatif envoyé au téléphone du client, et confirmation automatique des commandes qui remplissent les conditions. Ce sont trois réglages distincts.',
  save: 'Enregistrer',
  saved: 'Réglages enregistrés',
  lastSaved: 'Enregistré le {date}',
  defaults: 'Valeurs par défaut (jamais modifiées)',
  invalidNumber: 'Saisissez un nombre entier entre {min} et {max}',
  invalidAmount: 'Saisissez un montant entre {min} et {max} DZD avec deux décimales, par exemple 15000.00',
  confirmation: {
    title: 'Confirmation par l’équipe',
    lead: 'La file d’appels donne une commande à la fois à chaque agent. Les commandes que personne n’arrive à confirmer sont annulées comme injoignables.',
    fields: {
      expiryHours: { label: 'Annuler les commandes non confirmées après (heures)', hint: 'Seulement les commandes encore en attente de confirmation, sans rappel prévu plus tard. Une commande confirmée n’expire jamais.' },
      maxCallAttempts: { label: 'Appels sans réponse avant annulation', hint: 'Les issues « pas de réponse » et « numéro erroné » comptent. Ce nombre atteint, la commande est annulée comme injoignable.' },
      callLockMinutes: { label: 'Durée de réservation d’une commande par un agent (minutes)', hint: 'Passé ce délai, un autre agent peut la prendre dans la file.' },
      callbackReminderMinutes: { label: 'Faire remonter les rappels en avance (minutes)', hint: 'Un rappel programmé revient en tête de file ce délai avant son heure.' },
    },
  },
  phone_verification: {
    title: 'Vérification du téléphone',
    lead: 'Un code à usage unique envoyé par SMS ou WhatsApp. Un code correct marque le téléphone comme vérifié ; il ne confirme jamais la commande à lui seul.',
    noProvider: 'Aucun fournisseur SMS ou WhatsApp n’est encore connecté et activé : la vérification reste désactivée et aucun code n’est envoyé.',
    fields: {
      mode: { label: 'Mode', hint: '« Facultatif » permet au client de demander un code depuis la page de sa commande. « Commandes à risque » en envoie aussi un automatiquement quand le risque atteint le seuil.' },
      riskThreshold: { label: 'Seuil de risque', hint: 'Utilisé par le mode « Commandes à risque ».' },
      codeTtlMinutes: { label: 'Validité du code (minutes)', hint: '' },
      maxAttempts: { label: 'Codes erronés autorisés', hint: 'Au-delà, la vérification est bloquée pour la commande et l’équipe la confirme par téléphone.' },
      resendSeconds: { label: 'Attente avant un nouveau code (secondes)', hint: '' },
      maxSendsPerOrder: { label: 'Codes par commande', hint: '' },
      maxSendsPerPhonePerDay: { label: 'Codes par numéro et par jour', hint: 'Sur toutes les commandes passées avec ce numéro.' },
    },
    options: {
      mode: { off: 'Désactivé', optional: 'Facultatif', required_for_risk: 'Commandes à risque' },
      riskThreshold: { medium: 'Risque moyen et plus', high: 'Risque élevé seulement' },
    },
  },
  auto_confirmation: {
    title: 'Confirmation automatique',
    lead: 'Confirme une commande sans appel seulement si toutes les conditions ci-dessous sont remplies. Elle n’annule jamais une commande et ne libère jamais une commande en revue.',
    fields: {
      enabled: { label: 'Confirmer automatiquement les commandes éligibles', hint: 'Désactivé par défaut.' },
      maxTotal: { label: 'Montant maximal de la commande (DZD)', hint: '' },
      maxRiskLevel: { label: 'Risque maximal accepté', hint: '' },
      minDeliveredOrders: { label: 'Commandes livrées requises', hint: 'Commandes précédentes livrées au même numéro de téléphone.' },
      requirePhoneVerified: { label: 'Exiger un téléphone vérifié', hint: 'Nécessite la vérification du téléphone.' },
    },
    options: {
      maxRiskLevel: { low: 'Risque faible' },
    },
  },
};
