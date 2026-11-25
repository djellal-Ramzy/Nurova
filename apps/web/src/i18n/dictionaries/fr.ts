import type { Dictionary } from './en';

export const fr = {
  meta: {
    title: 'Nuvora — Une boutique choisie avec soin, des prix en dinars',
    description:
      'Nuvora est une boutique en ligne algérienne au catalogue court et soigneusement choisi. Commandez en une minute, sans créer de compte.',
  },

  common: {
    skipToContent: 'Aller au contenu',
    language: 'Langue',
    loading: 'Chargement',
    retry: 'Réessayer',
    cancel: 'Annuler',
    save: 'Enregistrer',
    close: 'Fermer',
    back: 'Retour',
    previous: 'Précédent',
    next: 'Suivant',
    optional: 'Facultatif',
    pageOf: 'Page {page} sur {total}',
    never: 'Jamais',
    backToHome: "Retour à l'accueil",
    openMenu: 'Ouvrir le menu',
    home: 'Accueil',
    theme: 'Apparence',
    themeLight: 'Clair',
    themeDark: 'Sombre',
    themeSystem: 'Comme mon appareil',
  },

  nav: {
    shop: 'Boutique',
    about: 'À propos',
    faq: 'Aide',
    contact: 'Contact',
    deliveryReturns: 'Livraison et retours',
    privacy: 'Confidentialité',
    terms: 'Conditions de vente',
    trackOrder: 'Suivre une commande',
    staffAccess: 'Accès équipe',
    primary: 'Navigation principale',
    footer: 'Navigation de pied de page',
  },

  home: {
    heroTitle: 'Moins de choses, mieux choisies, à prix affichés en dinars.',
    heroLead:
      "Nuvora est une seule boutique, avec un catalogue court dont nous répondons. Vous commandez en une minute : un nom, un numéro de téléphone, une adresse. Ni compte, ni mot de passe.",
    heroPrimary: 'Voir comment commander',
    heroSecondary: 'Découvrir la boutique',
    preOpening: 'Le catalogue est en préparation. La commande en ligne ouvre bientôt.',
    stepsTitle: 'Du produit à votre porte en quatre étapes',
    steps: [
      {
        title: 'Choisissez vos produits',
        body: "Parcourez le catalogue librement et ajoutez ce qui vous plaît au panier. Rien ne vous demande de vous connecter.",
      },
      {
        title: 'Indiquez où livrer',
        body: 'Votre nom, votre numéro de téléphone et votre adresse de livraison nous suffisent.',
      },
      {
        title: 'Vérifiez le total',
        body: 'Choisissez parmi les modes de livraison et de paiement proposés pour votre adresse. Le montant complet en dinars est affiché avant de confirmer.',
      },
      {
        title: 'Suivez votre commande',
        body: "Vous recevez aussitôt une référence de commande et pouvez la suivre jusqu'à sa remise.",
      },
    ],
    promisesTitle: 'Ce à quoi nous nous tenons',
    promises: [
      {
        title: 'Le prix affiché est le prix payé',
        body: 'Les prix sont en dinars algériens, et les frais de livraison sont ajoutés avant la confirmation, jamais après.',
      },
      {
        title: 'Aucun compte exigé',
        body: "Acheter ici ne dépend jamais d'un mot de passe. Une commande, c'est une personne, un téléphone et une adresse.",
      },
      {
        title: 'Votre langue',
        body: 'Toute la boutique se lit naturellement en arabe, en français et en anglais, et retient votre choix.',
      },
      {
        title: 'Vos coordonnées restent liées à votre commande',
        body: 'Nous les utilisons pour préparer et livrer ce que vous avez commandé, et pour rien d’autre.',
      },
    ],
    helpTitle: 'Une question avant de commander ?',
    helpBody: "La page d'aide répond aux plus fréquentes. Si la vôtre n'y figure pas, écrivez-nous.",
    helpPrimary: "Lire la page d'aide",
    helpSecondary: 'Nous contacter',
  },

  about: {
    title: 'À propos de Nuvora',
    lead: 'Une seule boutique, tenue par une petite équipe, autour d’une idée : acheter en ligne doit être simple et sans surprise.',
    sections: [
      {
        title: 'Un catalogue court, par choix',
        paragraphs: [
          "Nous préférons proposer quelques produits que nous connaissons bien plutôt qu'un millier dont nous ne pourrions pas répondre. Chaque article du catalogue y figure parce que quelqu'un de l'équipe a jugé qu'il le méritait.",
        ],
      },
      {
        title: 'Pensée pour la façon d’acheter en Algérie',
        paragraphs: [
          'Les prix sont en dinars. Commander demande un nom, un numéro de téléphone et une adresse. La boutique parle arabe, français et anglais, et elle est conçue d’abord pour le téléphone que vous tenez en main.',
        ],
      },
      {
        title: 'Clair avant de vous engager',
        paragraphs: [
          "Vous voyez les frais de livraison et le montant total avant de confirmer une commande. Si un point reste flou, une personne vous répond.",
        ],
      },
    ],
  },

  contact: {
    title: 'Nous contacter',
    lead: 'Une question sur un produit, une commande ou une livraison ? Joignez-nous par l’un des moyens ci-dessous.',
    email: 'E-mail',
    phone: 'Téléphone',
    address: 'Adresse',
    notConfigured:
      'Nos moyens de contact sont en cours de mise en place et apparaîtront très bientôt sur cette page.',
    faqPrompt: "Vous trouverez peut-être votre réponse plus vite sur la page d'aide.",
    faqLink: "Ouvrir la page d'aide",
  },

  faq: {
    title: 'Aide',
    lead: 'Les réponses aux questions les plus fréquentes avant de passer commande.',
    items: [
      {
        question: 'Faut-il un compte pour commander ?',
        answer:
          'Non. Vous commandez en tant qu’invité avec votre nom, votre numéro de téléphone et votre adresse de livraison. Nous ne vous demandons jamais de créer un mot de passe.',
      },
      {
        question: 'Dans quelle monnaie sont affichés les prix ?',
        answer:
          'Tous les prix sont en dinars algériens (DZD). Les frais de livraison et le total sont affichés avant la confirmation.',
      },
      {
        question: 'Comment se passent la livraison et le paiement ?',
        answer:
          'Au moment de commander, vous choisissez parmi les modes de livraison et de paiement disponibles pour votre adresse. Seules les options qui vous concernent réellement sont proposées.',
      },
      {
        question: 'Puis-je suivre ma commande ?',
        answer:
          "Oui. Chaque commande reçoit une référence dès qu'elle est passée, et vous pouvez l'utiliser pour la suivre jusqu'à la livraison.",
      },
      {
        question: 'Dans quelles langues la boutique est-elle disponible ?',
        answer:
          'En arabe, en français et en anglais. Utilisez le sélecteur de langue en haut de chaque page. Votre choix est mémorisé.',
      },
      {
        question: 'Comment mes données personnelles sont-elles utilisées ?',
        answer:
          'Uniquement pour préparer, livrer et suivre votre commande. La page Confidentialité le détaille.',
      },
    ],
  },

  deliveryReturns: {
    title: 'Livraison et retours',
    lead: 'Comment votre commande vous parvient, et que faire si quelque chose ne va pas.',
    sections: [
      {
        title: 'Modes de livraison',
        paragraphs: [
          'Les modes de livraison et leur coût dépendent de votre adresse. Ils sont indiqués au moment de commander, et le coût est ajouté à votre total avant la confirmation.',
        ],
      },
      {
        title: 'Réception de la commande',
        paragraphs: [
          'Restez joignable par téléphone le jour de la livraison. À l’arrivée du colis, vérifiez qu’il correspond à votre commande avant le départ du livreur.',
        ],
      },
      {
        title: 'En cas de problème',
        paragraphs: [
          'Si un article arrive abîmé, incomplet ou différent de votre commande, contactez-nous au plus vite avec votre référence de commande. Nous organisons un échange ou un remboursement selon les conditions de vente.',
        ],
      },
      {
        title: 'Retours',
        paragraphs: [
          'Un produit peut être retourné non utilisé, dans son emballage d’origine, dans les conditions prévues par les conditions de vente. Contactez-nous avant tout renvoi afin que nous vous indiquions la marche à suivre.',
        ],
      },
    ],
  },

  privacy: {
    title: 'Confidentialité',
    lead: 'Ce que nous recueillons lorsque vous commandez, pourquoi, et ce que vous pouvez nous demander.',
    sections: [
      {
        title: 'Ce que nous recueillons',
        paragraphs: [
          'Pour traiter une commande, nous recueillons votre nom, votre numéro de téléphone et votre adresse de livraison. Nous ne demandons pas de mot de passe et vous n’avez pas besoin de compte.',
        ],
      },
      {
        title: 'Pourquoi nous les recueillons',
        paragraphs: [
          'Ces informations servent à confirmer, préparer et livrer votre commande, et à vous contacter à son sujet. Elles ne sont transmises au transporteur que dans la mesure nécessaire à la livraison.',
        ],
      },
      {
        title: 'Cookies',
        paragraphs: [
          'La boutique utilise un petit nombre de cookies nécessaires à son fonctionnement, comme celui qui mémorise votre langue.',
        ],
      },
      {
        title: 'Vos droits',
        paragraphs: [
          'Vous pouvez demander à consulter, corriger ou supprimer les données personnelles que nous détenons à votre sujet, conformément à la loi algérienne sur la protection des données personnelles (loi 18-07). Écrivez-nous depuis la page Contact.',
        ],
      },
    ],
  },

  terms: {
    title: 'Conditions de vente',
    lead: 'Les règles qui s’appliquent lorsque vous passez commande chez Nuvora.',
    sections: [
      {
        title: 'Commandes',
        paragraphs: [
          'Une commande est passée lorsque vous la confirmez. Nous pouvons vous appeler au numéro indiqué pour la confirmer avant sa préparation.',
        ],
      },
      {
        title: 'Prix',
        paragraphs: [
          'Les prix sont exprimés en dinars algériens. Le prix applicable est celui affiché au moment où vous confirmez votre commande, avec les frais de livraison affichés à ce moment-là.',
        ],
      },
      {
        title: 'Paiement',
        paragraphs: [
          'Les moyens de paiement disponibles pour votre commande sont ceux proposés au moment de commander.',
        ],
      },
      {
        title: 'Livraison, retours et remboursements',
        paragraphs: [
          'La livraison, les retours et les remboursements suivent la page Livraison et retours, qui fait partie des présentes conditions.',
        ],
      },
      {
        title: 'Droit applicable',
        paragraphs: ['Les présentes conditions sont régies par le droit algérien.'],
      },
    ],
  },

  unavailable: {
    badge: 'Ouverture prochaine',
    catalogTitle: "Le catalogue n'est pas encore ouvert",
    catalogBody:
      "Nous préparons les premiers produits. Cette page les présentera dès l'ouverture du catalogue.",
    cartTitle: 'Votre panier sera ici',
    cartBody: "Le panier ouvre en même temps que le catalogue. Il n'y a encore rien à acheter.",
    checkoutTitle: "La commande n'est pas encore ouverte",
    checkoutBody:
      'La commande ouvre en même temps que le catalogue. Vous pourrez commander sans créer de compte.',
    trackTitle: "Le suivi de commande n'est pas encore ouvert",
    trackBody:
      'Le suivi ouvre en même temps que la commande en ligne. Chaque commande recevra une référence pour la suivre.',
    learnMore: 'Comment se passera la commande',
  },

  notFound: {
    title: "Cette page n'existe pas",
    body: "L'adresse est peut-être mal saisie, ou la page a été déplacée.",
  },

  errorPage: {
    title: 'Un problème est survenu de notre côté',
    body: "La page n'a pas pu s'afficher. Vous pouvez réessayer.",
  },

  footer: {
    tagline: 'Une boutique choisie avec soin, des prix en dinars.',
    storeHeading: 'Boutique',
    helpHeading: 'Aide',
    legalHeading: 'Mentions',
    rights: 'Nuvora. Tous droits réservés.',
  },

  auth: {
    title: "Connexion à l'espace de gestion",
    lead: "Réservé à l'équipe de la boutique. Les clients n'ont jamais besoin de se connecter pour commander.",
    email: 'E-mail',
    password: 'Mot de passe',
    showPassword: 'Afficher le mot de passe',
    hidePassword: 'Masquer le mot de passe',
    submit: 'Se connecter',
    submitting: 'Connexion',
    noSelfSignup: 'Les comptes sont créés par un administrateur de la boutique.',
    backToStore: 'Retour à la boutique',
    sessionExpired: 'Votre session a pris fin. Reconnectez-vous pour continuer.',
    signedOut: 'Vous êtes déconnecté.',
    checkingSession: 'Vérification de votre session',
    errors: {
      invalidCredentials: "L'e-mail ou le mot de passe est incorrect.",
      tooManyAttempts: 'Trop de tentatives. Patientez quelques minutes avant de réessayer.',
      mfaUnsupported:
        "Ce compte exige la validation en deux étapes, qui n'est pas encore disponible. Contactez le propriétaire de la boutique.",
    },
  },

  customer: {
    account: 'Mon compte',
    signIn: {
      title: 'Connexion',
      lead: 'Vos coupons, offres et commandes au même endroit.',
      email: 'E-mail',
      password: 'Mot de passe',
      submit: 'Se connecter',
      forgot: 'Mot de passe oublié ?',
      noAccount: 'Pas encore de compte ?',
      register: 'En créer un',
      or: 'ou',
      notVerified: 'Votre adresse e-mail n’est pas encore confirmée.',
      resend: 'Renvoyer le lien',
      resent: 'Si cette adresse a un compte en attente de confirmation, un nouveau lien arrive.',
    },
    google: {
      continue: 'Continuer avec Google',
      failed: 'La connexion avec Google n’a pas abouti. Réessayez ou utilisez votre e-mail.',
    },
    register: {
      title: 'Créer votre compte',
      lead: 'Recevez coupons et offres réservés aux membres. Commander ne demande jamais de compte.',
      fullName: 'Nom complet',
      phone: 'Téléphone (facultatif)',
      phoneHint: 'Par exemple 0555 12 34 56. Sert uniquement à remplir vos commandes plus vite.',
      marketing: 'Envoyez-moi offres et coupons par e-mail (désinscription à tout moment).',
      terms: 'J’accepte les conditions d’utilisation et la politique de confidentialité.',
      termsLink: 'Conditions d’utilisation',
      privacyLink: 'Politique de confidentialité',
      submit: 'Créer mon compte',
      haveAccount: 'Déjà un compte ?',
      checkTitle: 'Consultez votre boîte de réception',
      checkBody: 'Si cette adresse peut être utilisée, nous y avons envoyé un lien de confirmation, valable 24 heures.',
    },
    verify: {
      title: 'Confirmation de votre e-mail',
      working: 'Confirmation…',
      failed: 'Ce lien ne peut pas être utilisé.',
      resendPrompt: 'Saisissez votre e-mail pour recevoir un nouveau lien.',
    },
    forgot: {
      title: 'Réinitialiser le mot de passe',
      lead: 'Saisissez l’e-mail de votre compte ; nous vous enverrons un lien.',
      submit: 'Envoyer le lien',
      sentTitle: 'Consultez votre boîte de réception',
      sentBody: 'Si un compte utilise cette adresse, un lien valable 30 minutes arrive.',
      back: 'Retour à la connexion',
    },
    reset: {
      title: 'Choisir un nouveau mot de passe',
      newPassword: 'Nouveau mot de passe',
      confirm: 'Répétez le nouveau mot de passe',
      submit: 'Enregistrer le mot de passe',
      done: 'Votre mot de passe est changé et tous vos appareils ont été déconnectés. Connectez-vous avec le nouveau.',
      missingToken: 'Ce lien est incomplet. Demandez-en un nouveau.',
    },
    confirmEmail: {
      title: 'Confirmation de votre nouvelle adresse',
      done: 'Votre adresse e-mail est changée. Connectez-vous avec la nouvelle adresse.',
    },
    welcome: {
      title: 'Bienvenue',
      lead: 'Une dernière étape avant que votre compte soit prêt.',
      submit: 'Continuer',
    },
  },

  validation: {
    termsRequired: 'Vous devez accepter les conditions pour créer un compte.',
    algerianPhone: 'Saisissez un numéro algérien, par exemple 0555 12 34 56.',
    required: 'Ce champ est obligatoire.',
    email: 'Saisissez une adresse e-mail valide.',
    emailTooLong: 'Cette adresse e-mail est trop longue.',
    nameTooShort: 'Saisissez au moins {min} caractères.',
    nameTooLong: 'Utilisez au plus {max} caractères.',
    phone: 'Saisissez un numéro valide, par exemple +213 555 12 34 56.',
    passwordsDiffer: 'Les deux mots de passe ne correspondent pas.',
    passwordSame: "Le nouveau mot de passe doit différer de l'actuel.",
    password: {
      too_short: 'Au moins {min} caractères',
      too_long: 'Au plus {max} caractères',
      not_enough_character_classes:
        'Au moins {classes} types parmi : minuscules, majuscules, chiffres, symboles',
      contains_personal_info: "Ne contient ni le nom ni l'adresse e-mail",
      too_common: "N'est pas un mot de passe courant",
    },
  },

  errors: {
    network: 'Le serveur est injoignable. Vérifiez votre connexion et réessayez.',
    unexpected: 'Une erreur est survenue. Réessayez.',
    validation: 'Certaines informations ont été refusées. Vérifiez le formulaire et réessayez.',
    unauthorized: 'Votre session a pris fin. Reconnectez-vous.',
    forbidden: "Vous n'avez pas l'autorisation d'effectuer cette action.",
    notFound: "Cet élément n'existe plus.",
    conflict: "Cette modification entre en conflit avec l'état actuel. Actualisez et réessayez.",
    rateLimited: 'Trop de requêtes. Patientez un instant avant de réessayer.',
    codes: {
      email_not_verified: 'Confirmez d’abord votre adresse e-mail avec le lien que nous vous avons envoyé.',
      invalid_or_expired_token: 'Ce lien est invalide ou a expiré. Demandez-en un nouveau.',
      onboarding_required: 'Acceptez les conditions pour continuer.',
      recent_sign_in_required: 'Reconnectez-vous, puis réessayez.',
      already_verified: 'Cette adresse est déjà confirmée.',
      invalid_unsubscribe_link: 'Ce lien de désinscription est invalide.',
      email_taken: 'Cette adresse e-mail est déjà utilisée par un autre compte.',
      last_active_owner: 'La boutique doit conserver au moins un propriétaire actif.',
      unknown_role: "Ce rôle n'existe plus.",
      invalid_current_password: 'Le mot de passe actuel est incorrect.',
      password_unchanged: "Le nouveau mot de passe doit différer de l'actuel.",
      password_policy: 'Ce mot de passe ne respecte pas les règles de mot de passe.',
      mfa_unsupported:
        "Ce compte exige la validation en deux étapes, qui n'est pas encore disponible.",
    },
  },

  admin: {
    brand: 'Espace de gestion Nuvora',
    nav: {
      workspace: 'Espace de travail',
      team: 'Équipe',
      store: 'Boutique',
      overview: "Vue d'ensemble",
      users: 'Utilisateurs',
      roles: 'Rôles et permissions',
      modules: 'Modules de la boutique',
      account: 'Mon compte',
    },
    userMenu: {
      account: 'Mon compte',
      storefront: 'Voir la boutique',
      signOut: 'Se déconnecter',
      signingOut: 'Déconnexion',
    },
    breadcrumbRoot: 'Gestion',
    forbidden: {
      title: "Vous n'avez pas accès à cette page",
      body: "Votre rôle n'inclut pas la permission requise par cette page. Adressez-vous à un propriétaire de la boutique si vous en avez besoin.",
      action: "Aller à la vue d'ensemble",
    },
    loadError: {
      title: 'Le chargement a échoué',
    },

    overview: {
      title: "Vue d'ensemble",
      greeting: 'Bon retour, {name}',
      lead: "L'équipe, les accès et la sécurité en un coup d'œil. Les chiffres de vente apparaîtront ici une fois le module des commandes connecté.",
      teamCard: "Membres de l'équipe",
      teamHint: "Comptes de l'espace de gestion",
      rolesCard: 'Rôles',
      rolesHint: 'Aux permissions configurables',
      sessionsCard: 'Vos sessions actives',
      sessionsHint: 'Appareils connectés à votre compte',
      apiCard: "État de l'API",
      apiOnline: 'En ligne',
      apiOffline: 'Injoignable',
      apiHint: "Vérifié à l'instant",
      accessTitle: 'Vos accès',
      accessRole: 'Rôle',
      accessPermissions: 'Permissions',
      accessPermissionsValue: '{count} sur {total}',
      accessLastLogin: 'Dernière connexion',
      accessManage: 'Gérer mon compte',
      modulesTitle: 'Modules de la boutique',
      modulesBody:
        "{live} espaces de gestion sont connectés à l'API. {planned} autres attendent leur module backend.",
      modulesAction: "Voir l'état des modules",
      quickTitle: 'Raccourcis',
      quickNewUser: "Ajouter un membre à l'équipe",
      quickRoles: 'Revoir les permissions',
      quickSecurity: 'Vérifier mes sessions',
    },

    users: {
      title: 'Utilisateurs',
      lead: "Les personnes qui peuvent se connecter à l'espace de gestion.",
      create: 'Nouvel utilisateur',
      searchPlaceholder: 'Rechercher par nom ou e-mail',
      searchLabel: 'Rechercher des utilisateurs',
      filterRole: 'Rôle',
      allRoles: 'Tous les rôles',
      filterStatus: 'Statut',
      allStatuses: 'Tous les statuts',
      active: 'Actif',
      inactive: 'Inactif',
      clearFilters: 'Effacer les filtres',
      total: '{count} utilisateurs',
      columns: {
        user: 'Utilisateur',
        role: 'Rôle',
        status: 'Statut',
        lastLogin: 'Dernière connexion',
        created: 'Créé le',
        actions: 'Actions',
      },
      you: 'Vous',
      emptyTitle: 'Aucun utilisateur ne correspond à ces filtres',
      emptyBody: 'Essayez une autre recherche ou effacez les filtres.',
      rowActions: 'Actions pour {name}',
      actions: {
        view: 'Voir le détail',
        edit: 'Modifier le profil',
        changeRole: 'Changer de rôle',
        resetPassword: 'Définir un nouveau mot de passe',
        deactivate: 'Désactiver',
        activate: 'Activer',
        revokeSessions: 'Déconnecter partout',
        delete: 'Supprimer',
      },
      detail: {
        title: "Détail de l'utilisateur",
        email: 'E-mail',
        phone: 'Téléphone',
        language: 'Langue',
        role: 'Rôle',
        status: 'Statut',
        lastLogin: 'Dernière connexion',
        created: 'Créé le',
        updated: 'Dernière modification',
        noPhone: 'Non renseigné',
      },
      form: {
        createTitle: 'Nouvel utilisateur',
        createLead:
          'Le compte est actif immédiatement. Transmettez le mot de passe à son titulaire par un canal sûr.',
        editTitle: 'Modifier le profil',
        editLead: "Changer l'e-mail déconnecte l'utilisateur de tous ses appareils.",
        fullName: 'Nom complet',
        email: 'E-mail',
        phone: 'Téléphone',
        phoneHint: 'Format international, par exemple +213 555 12 34 56.',
        language: 'Langue',
        role: 'Rôle',
        rolePlaceholder: 'Choisir un rôle',
        roleHint: 'Vous ne pouvez attribuer que des rôles dont vous détenez vous-même les permissions.',
        password: 'Mot de passe initial',
        submitCreate: "Créer l'utilisateur",
        submitEdit: 'Enregistrer',
      },
      languages: { fr: 'Français', ar: 'Arabe' },
      roleDialog: {
        title: 'Changer de rôle',
        lead: 'Choisissez le nouveau rôle de {name}. Il s’applique dès sa prochaine requête.',
        submit: 'Changer de rôle',
      },
      passwordDialog: {
        title: 'Définir un nouveau mot de passe',
        lead: '{name} est déconnecté de tous ses appareils et devra utiliser le nouveau mot de passe.',
        newPassword: 'Nouveau mot de passe',
        submit: 'Définir le mot de passe',
      },
      confirm: {
        deactivateTitle: 'Désactiver {name} ?',
        deactivateBody:
          "La personne est déconnectée immédiatement et ne pourra plus se connecter avant d'être réactivée.",
        deactivateAction: 'Désactiver',
        revokeTitle: 'Déconnecter {name} partout ?',
        revokeBody: 'Tous les appareils connectés à ce compte sont déconnectés.',
        revokeAction: 'Déconnecter partout',
        deleteTitle: 'Supprimer {name} ?',
        deleteBody:
          "Le compte est retiré de l'espace de gestion et déconnecté. Son adresse e-mail ne pourra pas être réutilisée pour un nouveau compte.",
        deleteAction: "Supprimer l'utilisateur",
      },
      toast: {
        created: 'Utilisateur créé',
        updated: 'Profil enregistré',
        activated: 'Utilisateur activé',
        deactivated: 'Utilisateur désactivé',
        roleChanged: 'Rôle modifié',
        passwordReset: 'Mot de passe défini',
        sessionsRevoked: 'Utilisateur déconnecté partout',
        deleted: 'Utilisateur supprimé',
      },
    },

    roles: {
      title: 'Rôles et permissions',
      lead: 'Ce que chaque rôle peut faire. Les changements s’appliquent dès la prochaine requête des personnes concernées.',
      members: '{count} membres',
      systemRole: 'Rôle système',
      protectedNote:
        'Le rôle propriétaire détient toujours toutes les permissions et ne peut pas être modifié.',
      ownRoleNote: 'Vous ne pouvez pas modifier le rôle que vous détenez.',
      readOnlyNote: 'Vous pouvez consulter ce rôle, mais pas le modifier.',
      cannotGrant: 'Vous ne pouvez accorder que des permissions que vous détenez vous-même.',
      granted: '{count} permissions sur {total}',
      groupGranted: '{count} sur {total}',
      pendingChanges: '{count} modifications non enregistrées',
      discard: 'Annuler',
      save: 'Enregistrer les permissions',
      saved: 'Permissions enregistrées',
      selectRole: 'Rôles',
      emptyTitle: 'Aucun rôle à afficher',
      permissionGroups: {
        users: 'Utilisateurs',
        roles: 'Rôles',
        sessions: 'Sessions',
        audit: 'Audit',
        orders: 'Commandes',
        products: 'Produits',
        inventory: 'Stock',
        customers: 'Clients',
        shipping: 'Livraison',
        payouts: 'Reversements',
        discounts: 'Remises',
        marketing: 'Marketing',
        content: 'Contenu',
        reviews: 'Avis',
        reports: 'Rapports',
        settings: 'Paramètres',
      },
      permissions: {
        'users.read': "Voir les utilisateurs de l'espace de gestion",
        'users.write': 'Créer des utilisateurs et modifier leur profil',
        'users.manage_status': 'Activer ou désactiver des utilisateurs',
        'users.assign_role': "Changer le rôle d'un utilisateur",
        'users.reset_password': 'Définir le mot de passe d’un autre utilisateur',
        'users.delete': 'Supprimer des utilisateurs',
        'roles.read': 'Voir les rôles et les permissions',
        'roles.manage': 'Accorder ou retirer des permissions aux rôles',
        'sessions.manage': 'Déconnecter les autres utilisateurs de leurs appareils',
        'audit.read': "Consulter le journal d'audit",
        'orders.read': 'Voir les commandes',
        'orders.write': 'Modifier les commandes',
        'orders.confirm': 'Traiter la file de confirmation',
        'orders.cancel': 'Annuler des commandes',
        'orders.export': 'Exporter les commandes',
        'products.read': 'Voir le catalogue',
        'products.write': 'Créer et modifier des produits',
        'products.publish': 'Publier ou archiver des produits',
        'products.delete': 'Supprimer des produits',
        'inventory.read': 'Voir les niveaux et mouvements de stock',
        'inventory.adjust': 'Ajuster le stock',
        'customers.read': 'Voir les clients',
        'customers.write': 'Modifier les clients',
        'customers.manage_risk': 'Gérer les exceptions de risque et la liste de surveillance',
        'shipping.read': 'Voir les expéditions et les transporteurs',
        'shipping.manage': 'Créer des expéditions, gérer transporteurs et tarifs',
        'payouts.read': 'Voir les reversements de paiement à la livraison',
        'payouts.reconcile': 'Rapprocher les reversements de paiement à la livraison',
        'discounts.read': 'Voir les promotions et les coupons',
        'discounts.write': 'Gérer les promotions et les coupons',
        'marketing.read': 'Voir les données marketing et les dépenses publicitaires',
        'marketing.manage': 'Gérer le suivi, les pages d’atterrissage et les dépenses publicitaires',
        'content.read': "Voir les pages et les sections d'accueil",
        'content.write': "Modifier les pages et les sections d'accueil",
        'reviews.moderate': 'Modérer les avis sur les produits',
        'reports.read': 'Voir les rapports opérationnels',
        'reports.financial': 'Voir les rapports financiers',
        'settings.read': 'Voir les paramètres de la boutique',
        'settings.write': 'Modifier les paramètres de la boutique',
        'integrations.manage': "Gérer les identifiants d'intégration",
      },
      roleNames: {
        owner: 'Propriétaire',
        administrator: 'Administrateur',
        order_manager: 'Responsable des commandes',
        inventory_manager: 'Responsable du stock',
        marketing_manager: 'Responsable marketing',
      },
    },

    account: {
      title: 'Mon compte',
      lead: 'Votre profil, votre mot de passe et les appareils connectés à votre compte.',
      profileTitle: 'Profil',
      profileNote: 'Votre profil est géré par un administrateur des utilisateurs.',
      fullName: 'Nom complet',
      email: 'E-mail',
      phone: 'Téléphone',
      language: 'Langue',
      role: 'Rôle',
      lastLogin: 'Dernière connexion',
      noPhone: 'Non renseigné',
      passwordTitle: 'Mot de passe',
      passwordLead: 'Changer de mot de passe vous déconnecte de tous vos autres appareils.',
      currentPassword: 'Mot de passe actuel',
      newPassword: 'Nouveau mot de passe',
      confirmPassword: 'Confirmer le nouveau mot de passe',
      passwordRules: 'Règles de mot de passe',
      changePassword: 'Changer le mot de passe',
      passwordChanged: 'Mot de passe modifié',
      sessionsTitle: 'Appareils connectés',
      sessionsLead: 'Déconnectez tout appareil que vous ne reconnaissez pas.',
      thisDevice: 'Cet appareil',
      unknownDevice: 'Appareil inconnu',
      deviceOn: '{browser} sur {os}',
      ipAddress: 'Adresse IP',
      signedIn: 'Connecté',
      expires: 'Expire',
      revoke: 'Déconnecter',
      revokeLabel: 'Déconnecter {device}',
      revoked: 'Appareil déconnecté',
      signOutAll: 'Déconnecter tous les appareils',
      signOutAllTitle: 'Déconnecter tous les appareils ?',
      signOutAllBody:
        "Cela inclut l'appareil que vous utilisez en ce moment. Vous devrez vous reconnecter.",
      signOutAllAction: 'Déconnecter partout',
    },

    modules: {
      title: 'Modules de la boutique',
      lead: "Quelles parties de l'espace de gestion sont connectées à l'API, et lesquelles attendent leur module backend.",
      live: 'Connecté',
      planned: 'En attente du backend',
      liveTitle: "Connecté à l'API",
      liveItems: {
        users: 'Utilisateurs',
        roles: 'Rôles et permissions',
        account: 'Compte et sessions',
      },
      open: 'Ouvrir',
      detailLead:
        "Ce module n'a pas encore de module API fonctionnel : rien ne peut donc être géré depuis cet écran. Il sera activé dès la livraison du backend.",
      modelsTitle: 'Tables de base de données prêtes',
      modelsNone: "Aucune table dédiée. Ce module lit les données d'autres modules.",
      permissionsTitle: 'Permissions réservées',
      permissionsNone: "Aucune permission n'est encore réservée à ce module.",
      missingTitle: 'Ce qui manque',
      missingBody: 'Un module NestJS exposant des points d’accès REST pour ce domaine dans apps/api.',
      backToModules: 'Tous les modules',
      areas: {
        catalog: 'Catalogue',
        sales: 'Ventes et expédition',
        growth: 'Croissance',
        operations: 'Exploitation',
      },
      items: {
        products: {
          name: 'Produits',
          summary: 'Produits, options, variantes, médias et lots.',
        },
        categories: {
          name: 'Catégories et collections',
          summary: "L'arborescence du catalogue, les collections et les étiquettes.",
        },
        inventory: {
          name: 'Stock',
          summary: 'Stock par emplacement, mouvements et réservations.',
        },
        orders: {
          name: 'Commandes',
          summary: 'Paniers invités, file de confirmation, factures et retours.',
        },
        customers: {
          name: 'Clients',
          summary: 'Fiches clients, adresses, notes et profil de risque.',
        },
        shipping: {
          name: 'Livraison',
          summary: 'Wilayas, communes, points relais, transporteurs, tarifs et expéditions.',
        },
        payments: {
          name: 'Paiements',
          summary: 'Paiements et rapprochement des reversements de paiement à la livraison.',
        },
        discounts: {
          name: 'Remises et coupons',
          summary: 'Promotions, codes de réduction et leurs utilisations.',
        },
        marketing: {
          name: 'Marketing et suivi',
          summary: 'Intégrations de suivi, attribution, dépenses publicitaires et pages d’atterrissage.',
        },
        reviews: {
          name: 'Avis',
          summary: 'Modération des avis sur les produits.',
        },
        content: {
          name: 'Contenu de la boutique',
          summary: "Pages et sections de la page d'accueil.",
        },
        reports: {
          name: 'Analyses et rapports',
          summary: 'Rapports opérationnels et financiers.',
        },
        notifications: {
          name: 'Notifications',
          summary: "Modèles de messages clients, règles et alertes de l'équipe.",
        },
        settings: {
          name: 'Paramètres de la boutique',
          summary: "Identité de la boutique, mentions légales et identifiants d'intégration.",
        },
        audit: {
          name: "Journal d'audit",
          summary: "L'historique non modifiable des actions de l'espace de gestion.",
        },
      },
    },
  },
} satisfies Dictionary;
