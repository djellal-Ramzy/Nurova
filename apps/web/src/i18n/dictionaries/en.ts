import type { PermissionGroup, PermissionKey } from '@nuvora/contracts';
import type { PlannedModuleArea, PlannedModuleKey } from '@/config/capabilities';

/** Body copy for a long-form page: a heading followed by paragraphs. */
type Section = { title: string; paragraphs: string[] };

const permissionGroups = {
  users: 'Users',
  roles: 'Roles',
  sessions: 'Sessions',
  audit: 'Audit',
  orders: 'Orders',
  products: 'Products',
  inventory: 'Inventory',
  customers: 'Customers',
  shipping: 'Shipping',
  payouts: 'Payouts',
  discounts: 'Discounts',
  marketing: 'Marketing',
  content: 'Content',
  reviews: 'Reviews',
  reports: 'Reports',
  settings: 'Settings',
} satisfies Record<PermissionGroup, string>;

const permissions = {
  'users.read': 'View back-office users',
  'users.write': 'Create users and edit their profile',
  'users.manage_status': 'Activate or deactivate users',
  'users.assign_role': 'Change the role of a user',
  'users.reset_password': 'Set a new password for another user',
  'users.delete': 'Delete users',
  'roles.read': 'View roles and permissions',
  'roles.manage': 'Grant or revoke permissions on roles',
  'sessions.manage': "Sign other users out of their devices",
  'audit.read': 'Read the audit log',
  'orders.read': 'View orders',
  'orders.write': 'Edit orders',
  'orders.confirm': 'Work the confirmation queue',
  'orders.cancel': 'Cancel orders',
  'orders.export': 'Export orders',
  'products.read': 'View the catalogue',
  'products.write': 'Create and edit products',
  'products.publish': 'Publish or archive products',
  'products.delete': 'Delete products',
  'inventory.read': 'View stock levels and movements',
  'inventory.adjust': 'Adjust stock',
  'customers.read': 'View customers',
  'customers.write': 'Edit customers',
  'customers.manage_risk': 'Manage risk overrides and the watchlist',
  'shipping.read': 'View shipments and carriers',
  'shipping.manage': 'Create shipments and manage carriers and rates',
  'payouts.read': 'View cash-on-delivery payouts',
  'payouts.reconcile': 'Reconcile cash-on-delivery payouts',
  'discounts.read': 'View promotions and coupons',
  'discounts.write': 'Manage promotions and coupons',
  'marketing.read': 'View marketing data and ad spend',
  'marketing.manage': 'Manage tracking, landing pages and ad spend',
  'content.read': 'View pages and homepage sections',
  'content.write': 'Edit pages and homepage sections',
  'reviews.moderate': 'Moderate product reviews',
  'reports.read': 'View operational reports',
  'reports.financial': 'View financial reports',
  'settings.read': 'View store settings',
  'settings.write': 'Edit store settings',
  'integrations.manage': 'Manage integration credentials',
} satisfies Record<PermissionKey, string>;

const plannedModules = {
  products: {
    name: 'Products',
    summary: 'Products, options, variants, media and bundles.',
  },
  categories: {
    name: 'Categories and collections',
    summary: 'The catalogue tree, curated collections and tags.',
  },
  inventory: {
    name: 'Inventory',
    summary: 'Stock per location, movements and reservations.',
  },
  orders: {
    name: 'Orders',
    summary: 'Guest carts, the confirmation queue, invoices and returns.',
  },
  customers: {
    name: 'Customers',
    summary: 'Customer records, addresses, notes and risk profile.',
  },
  shipping: {
    name: 'Delivery',
    summary: 'Wilayas, communes, stop desks, carriers, rates and shipments.',
  },
  payments: {
    name: 'Payments',
    summary: 'Payments and cash-on-delivery payout reconciliation.',
  },
  discounts: {
    name: 'Discounts and coupons',
    summary: 'Promotions, coupon codes and their redemptions.',
  },
  marketing: {
    name: 'Marketing and tracking',
    summary: 'Tracking integrations, attribution, ad spend and landing pages.',
  },
  reviews: {
    name: 'Reviews',
    summary: 'Moderation of product reviews.',
  },
  content: {
    name: 'Store content',
    summary: 'Pages and homepage sections.',
  },
  reports: {
    name: 'Analytics and reports',
    summary: 'Operational and financial reporting.',
  },
  notifications: {
    name: 'Notifications',
    summary: 'Customer message templates, rules and staff alerts.',
  },
  settings: {
    name: 'Store settings',
    summary: 'Store identity, legal details and integration credentials.',
  },
  audit: {
    name: 'Audit log',
    summary: 'The append-only record of back-office actions.',
  },
} satisfies Record<PlannedModuleKey, { name: string; summary: string }>;

const plannedAreas = {
  catalog: 'Catalogue',
  sales: 'Sales and fulfilment',
  growth: 'Growth',
  operations: 'Operations',
} satisfies Record<PlannedModuleArea, string>;

export const en = {
  meta: {
    title: 'Nuvora — A considered store, priced in dinars',
    description:
      'Nuvora is an Algerian online store with a short, carefully chosen catalogue. Order in a minute, without creating an account.',
  },

  common: {
    skipToContent: 'Skip to content',
    language: 'Language',
    loading: 'Loading',
    retry: 'Try again',
    cancel: 'Cancel',
    save: 'Save changes',
    close: 'Close',
    back: 'Back',
    previous: 'Previous',
    next: 'Next',
    optional: 'Optional',
    pageOf: 'Page {page} of {total}',
    never: 'Never',
    backToHome: 'Back to the home page',
    openMenu: 'Open menu',
    home: 'Home',
    theme: 'Appearance',
    themeLight: 'Light',
    themeDark: 'Dark',
    themeSystem: 'Match my device',
  },

  nav: {
    shop: 'Shop',
    about: 'About',
    faq: 'Help',
    contact: 'Contact',
    deliveryReturns: 'Delivery and returns',
    privacy: 'Privacy',
    terms: 'Terms of sale',
    trackOrder: 'Track an order',
    staffAccess: 'Staff sign-in',
    primary: 'Main navigation',
    footer: 'Footer navigation',
  },

  home: {
    heroTitle: 'Fewer things, chosen well, priced in dinars.',
    heroLead:
      'Nuvora is one store with a short catalogue we stand behind. You order in a minute, with a name, a phone number and an address. No account, no password.',
    heroPrimary: 'See how ordering works',
    heroSecondary: 'Read about the store',
    preOpening: 'The catalogue is being prepared. Online ordering opens soon.',
    stepsTitle: 'From product to doorstep in four steps',
    steps: [
      {
        title: 'Choose your products',
        body: 'Browse the catalogue freely and add what you want to your cart. Nothing asks you to sign in.',
      },
      {
        title: 'Tell us where to deliver',
        body: 'Your name, your phone number and your delivery address are all we need.',
      },
      {
        title: 'Check the total',
        body: 'Pick one of the delivery and payment options offered for your address. You see the full amount in dinars before you confirm.',
      },
      {
        title: 'Follow your order',
        body: 'You receive an order reference straight away and can follow the order until it reaches you.',
      },
    ],
    promisesTitle: 'What we hold ourselves to',
    promises: [
      {
        title: 'The price you see is the price you pay',
        body: 'Prices are shown in Algerian dinars, and the delivery cost is added before you confirm, never after.',
      },
      {
        title: 'No account required',
        body: 'Buying here never depends on a password. An order needs a person, a phone number and an address.',
      },
      {
        title: 'Your language',
        body: 'The whole store reads naturally in Arabic, French and English, and remembers your choice.',
      },
      {
        title: 'Your details stay with your order',
        body: 'We use your contact details to prepare and deliver what you ordered, and for nothing else.',
      },
    ],
    helpTitle: 'A question before you order?',
    helpBody: 'The help page answers the most common ones. If yours is not there, write to us.',
    helpPrimary: 'Read the help page',
    helpSecondary: 'Contact us',
  },

  about: {
    title: 'About Nuvora',
    lead: 'A single store, run by a small team, built around one idea: buying online should be simple and should not hold surprises.',
    sections: [
      {
        title: 'A short catalogue on purpose',
        paragraphs: [
          'We would rather offer a few products we know well than a thousand we cannot vouch for. Every item in the catalogue is there because someone on the team decided it deserved its place.',
        ],
      },
      {
        title: 'Built for how people shop in Algeria',
        paragraphs: [
          'Prices are in dinars. Ordering takes a name, a phone number and an address. The store speaks Arabic, French and English, and is designed for the phone in your hand first.',
        ],
      },
      {
        title: 'Clear before you commit',
        paragraphs: [
          'You see the cost of delivery and the total amount before confirming an order. If something about an order is unclear, a person answers.',
        ],
      },
    ] satisfies Section[],
  },

  contact: {
    title: 'Contact us',
    lead: 'A question about a product, an order or a delivery? Reach us through one of the channels below.',
    email: 'Email',
    phone: 'Phone',
    address: 'Address',
    notConfigured:
      'Our contact channels are being set up and will appear on this page shortly.',
    faqPrompt: 'You may find your answer faster on the help page.',
    faqLink: 'Open the help page',
  },

  faq: {
    title: 'Help',
    lead: 'Answers to what people ask most before placing an order.',
    items: [
      {
        question: 'Do I need an account to order?',
        answer:
          'No. You order as a guest with your name, your phone number and your delivery address. We never ask you to create a password.',
      },
      {
        question: 'In which currency are prices shown?',
        answer:
          'All prices are in Algerian dinars (DZD). The delivery cost and the total are shown before you confirm.',
      },
      {
        question: 'How do delivery and payment work?',
        answer:
          'At checkout you choose among the delivery and payment options available for your address. Only options that really apply to you are offered.',
      },
      {
        question: 'Can I follow my order?',
        answer:
          'Yes. Every order receives a reference when it is placed, and you can use it to follow the order until delivery.',
      },
      {
        question: 'In which languages is the store available?',
        answer:
          'Arabic, French and English. Use the language selector at the top of any page. Your choice is remembered.',
      },
      {
        question: 'How are my personal details used?',
        answer:
          'Only to prepare, deliver and follow up on your order. The privacy page explains this in detail.',
      },
    ],
  },

  deliveryReturns: {
    title: 'Delivery and returns',
    lead: 'How your order reaches you, and what to do if something is not right.',
    sections: [
      {
        title: 'Delivery options',
        paragraphs: [
          'The delivery options and their cost depend on your delivery address. They are listed at checkout, and the cost is added to your total before you confirm.',
        ],
      },
      {
        title: 'Receiving your order',
        paragraphs: [
          'Keep your phone reachable on the day of delivery. When the parcel arrives, check that it matches your order before the courier leaves.',
        ],
      },
      {
        title: 'If something is wrong',
        paragraphs: [
          'If an item arrives damaged, incomplete or different from what you ordered, contact us as soon as possible with your order reference. We will arrange an exchange or a refund according to the terms of sale.',
        ],
      },
      {
        title: 'Returns',
        paragraphs: [
          'A product can be returned unused, in its original packaging, under the conditions set out in the terms of sale. Contact us before sending anything back so that we can tell you how to proceed.',
        ],
      },
    ] satisfies Section[],
  },

  privacy: {
    title: 'Privacy',
    lead: 'What we collect when you order, why, and what you can ask of us.',
    sections: [
      {
        title: 'What we collect',
        paragraphs: [
          'To process an order we collect your name, your phone number and your delivery address. We do not ask for a password, and you do not need an account.',
        ],
      },
      {
        title: 'Why we collect it',
        paragraphs: [
          'These details are used to confirm, prepare and deliver your order, and to contact you about it. They are shared with the delivery company only as far as delivery requires.',
        ],
      },
      {
        title: 'Cookies',
        paragraphs: [
          'The store uses a small number of cookies that are necessary for it to work, such as the one that remembers your language.',
        ],
      },
      {
        title: 'Your rights',
        paragraphs: [
          'You may ask to see, correct or delete the personal data we hold about you, in accordance with Algerian law on the protection of personal data (Law 18-07). Write to us through the contact page.',
        ],
      },
    ] satisfies Section[],
  },

  terms: {
    title: 'Terms of sale',
    lead: 'The rules that apply when you place an order with Nuvora.',
    sections: [
      {
        title: 'Orders',
        paragraphs: [
          'An order is placed when you confirm it at checkout. We may contact you on the phone number you provided to confirm it before it is prepared.',
        ],
      },
      {
        title: 'Prices',
        paragraphs: [
          'Prices are stated in Algerian dinars. The price that applies is the one shown when you confirm your order, together with the delivery cost shown at that moment.',
        ],
      },
      {
        title: 'Payment',
        paragraphs: [
          'The payment methods available for your order are those offered at checkout.',
        ],
      },
      {
        title: 'Delivery, returns and refunds',
        paragraphs: [
          'Delivery, returns and refunds follow the delivery and returns page, which forms part of these terms.',
        ],
      },
      {
        title: 'Applicable law',
        paragraphs: ['These terms are governed by Algerian law.'],
      },
    ] satisfies Section[],
  },

  /** Honest states for storefront features that are waiting on their API. */
  unavailable: {
    badge: 'Opening soon',
    catalogTitle: 'The catalogue is not open yet',
    catalogBody:
      'We are preparing the first products. This page will list them as soon as the catalogue opens.',
    cartTitle: 'Your cart will live here',
    cartBody: 'The cart opens together with the catalogue. There is nothing to buy just yet.',
    checkoutTitle: 'Checkout is not open yet',
    checkoutBody:
      'Ordering opens together with the catalogue. You will be able to order without creating an account.',
    trackTitle: 'Order tracking is not open yet',
    trackBody:
      'Tracking opens together with online ordering. Each order will receive a reference to follow it.',
    learnMore: 'How ordering will work',
  },

  notFound: {
    title: 'This page does not exist',
    body: 'The address may be mistyped, or the page may have moved.',
  },

  errorPage: {
    title: 'Something went wrong on our side',
    body: 'The page could not be displayed. You can try again.',
  },

  footer: {
    tagline: 'A considered store, priced in dinars.',
    storeHeading: 'Store',
    helpHeading: 'Help',
    legalHeading: 'Legal',
    rights: 'Nuvora. All rights reserved.',
  },

  auth: {
    title: 'Sign in to the back office',
    lead: 'For store staff only. Customers never need to sign in to order.',
    email: 'Email',
    password: 'Password',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    submit: 'Sign in',
    submitting: 'Signing in',
    noSelfSignup: 'Accounts are created by a store administrator.',
    backToStore: 'Back to the store',
    sessionExpired: 'Your session has ended. Sign in again to continue.',
    signedOut: 'You have been signed out.',
    checkingSession: 'Checking your session',
    errors: {
      invalidCredentials: 'The email or password is incorrect.',
      tooManyAttempts: 'Too many attempts. Wait a few minutes before trying again.',
      mfaUnsupported:
        'This account requires two-step verification, which is not available yet. Contact the store owner.',
    },
  },

  customer: {
    accountArea: {
      nav: {
        profile: 'Profile',
        addresses: 'Addresses',
        orders: 'Orders',
        security: 'Security',
      },
      signOut: 'Sign out',
      loading: 'Loading your account',
      profile: {
        title: 'Profile',
        fullName: 'Full name',
        phone: 'Phone',
        language: 'Language of our emails',
        save: 'Save',
        saved: 'Saved.',
        email: 'Email',
        marketingTitle: 'Offers and coupons by email',
        marketingHint: 'Member-only offers. You can stop at any time; every email has an unsubscribe link.',
      },
      addresses: {
        title: 'Saved addresses',
        empty: 'No saved address yet.',
        add: 'Add an address',
        edit: 'Edit',
        delete: 'Delete',
        deleteConfirm: 'Delete this address?',
        wilaya: 'Wilaya',
        commune: 'Commune',
        communeNone: 'Not specified',
        choose: 'Choose…',
        addressLine: 'Address',
        landmark: 'Landmark',
        makeDefault: 'Use as my default address',
        default: 'Default',
        save: 'Save the address',
        cancel: 'Cancel',
        unavailable: 'Saving addresses is not available yet.',
      },
      orders: {
        title: 'My orders',
        empty: 'Orders you place while signed in will appear here.',
        number: 'Order',
        date: 'Date',
        status: 'Status',
        total: 'Total',
        previous: 'Previous',
        next: 'Next',
        statuses: {
          pending: 'Received',
          awaiting_confirmation: 'Awaiting confirmation',
          confirmed: 'Confirmed',
          preparing: 'Being prepared',
          ready_to_ship: 'Ready to ship',
          shipped: 'Shipped',
          out_for_delivery: 'Out for delivery',
          delivered: 'Delivered',
          cancelled: 'Cancelled',
          returned: 'Returned',
          failed_delivery: 'Delivery failed',
        },
      },
      security: {
        passwordTitle: 'Password',
        currentPassword: 'Current password',
        savePassword: 'Change the password',
        passwordSaved: 'Password changed. Your other devices were signed out.',
        noPassword: 'Your account uses Google. To also sign in with a password, use “Forgot your password?” on the sign-in page.',
        emailTitle: 'Email address',
        newEmail: 'New email address',
        sendEmailLink: 'Send a confirmation link',
        emailLinkSent: 'A link was sent to the new address. Your address changes once you open it.',
        sessionsTitle: 'Signed-in devices',
        thisDevice: 'This device',
        revoke: 'Sign out',
        signOutEverywhere: 'Sign out everywhere',
        deleteTitle: 'Delete my account',
        deleteLead: 'Your profile, addresses and preferences are erased. Orders are kept for legal reasons. This cannot be undone.',
        deleteButton: 'Delete my account',
        deleteConfirm: 'Delete your account for good?',
        deleteGoogleHint: 'Sign in with Google again just before deleting.',
      },
    },
    account: 'My account',
    signIn: {
      title: 'Sign in',
      lead: 'Your coupons, offers and orders in one place.',
      email: 'Email',
      password: 'Password',
      submit: 'Sign in',
      forgot: 'Forgot your password?',
      noAccount: 'No account yet?',
      register: 'Create one',
      or: 'or',
      notVerified: 'Your email address is not confirmed yet.',
      resend: 'Send the link again',
      resent: 'If this address has an account waiting for confirmation, a new link is on its way.',
    },
    google: {
      continue: 'Continue with Google',
      failed: 'Google sign-in did not work. Try again or use your email.',
    },
    register: {
      title: 'Create your account',
      lead: 'Get member coupons and offers by email. Ordering never requires an account.',
      fullName: 'Full name',
      phone: 'Phone (optional)',
      phoneHint: 'For example 0555 12 34 56. Used only to fill in your orders faster.',
      marketing: 'Send me offers and coupons by email (you can stop anytime).',
      terms: 'I accept the terms of use and the privacy policy.',
      termsLink: 'Terms of use',
      privacyLink: 'Privacy policy',
      submit: 'Create my account',
      haveAccount: 'Already have an account?',
      checkTitle: 'Check your inbox',
      checkBody: 'If this address can be used, we sent a confirmation link to it. It is valid for 24 hours.',
    },
    verify: {
      title: 'Confirming your email',
      working: 'Confirming…',
      failed: 'This link cannot be used.',
      resendPrompt: 'Enter your email to receive a new link.',
    },
    forgot: {
      title: 'Reset your password',
      lead: 'Enter the email of your account; we will send you a link.',
      submit: 'Send the link',
      sentTitle: 'Check your inbox',
      sentBody: 'If an account uses this address, a link valid for 30 minutes is on its way.',
      back: 'Back to sign in',
    },
    reset: {
      title: 'Choose a new password',
      newPassword: 'New password',
      confirm: 'Repeat the new password',
      submit: 'Save the password',
      done: 'Your password is changed and every device was signed out. Sign in with the new one.',
      missingToken: 'This link is incomplete. Ask for a new one.',
    },
    confirmEmail: {
      title: 'Confirming your new address',
      done: 'Your email address is changed. Sign in with the new address.',
    },
    welcome: {
      title: 'Welcome',
      lead: 'One last step before your account is ready.',
      submit: 'Continue',
    },
  },

  validation: {
    termsRequired: 'You must accept the terms to create an account.',
    algerianPhone: 'Enter an Algerian number, for example 0555 12 34 56.',
    required: 'This field is required.',
    email: 'Enter a valid email address.',
    emailTooLong: 'This email address is too long.',
    nameTooShort: 'Enter at least {min} characters.',
    nameTooLong: 'Use at most {max} characters.',
    phone: 'Enter a valid phone number, for example +213 555 12 34 56.',
    passwordsDiffer: 'The two passwords do not match.',
    passwordSame: 'The new password must differ from the current one.',
    password: {
      too_short: 'At least {min} characters',
      too_long: 'At most {max} characters',
      not_enough_character_classes:
        'At least {classes} of: lowercase, uppercase, digits, symbols',
      contains_personal_info: 'Does not contain the name or the email address',
      too_common: 'Not a commonly used password',
    },
  },

  /** Messages for errors returned by the API, keyed by status or business code. */
  errors: {
    network: 'The server could not be reached. Check your connection and try again.',
    unexpected: 'Something went wrong. Try again.',
    validation: 'Some of the information was refused. Check the form and try again.',
    unauthorized: 'Your session has ended. Sign in again.',
    forbidden: 'You do not have permission to do this.',
    notFound: 'This item no longer exists.',
    conflict: 'This change conflicts with the current state. Refresh and try again.',
    rateLimited: 'Too many requests. Wait a moment before trying again.',
    codes: {
      email_not_verified: 'Confirm your email address first: use the link we sent you.',
      invalid_or_expired_token: 'This link is invalid or has expired. Ask for a new one.',
      onboarding_required: 'Accept the terms to continue.',
      recent_sign_in_required: 'Sign in again, then retry.',
      already_verified: 'This address is already confirmed.',
      invalid_unsubscribe_link: 'This unsubscribe link is invalid.',
      email_taken: 'This email address is already used by another account.',
      last_active_owner: 'The store must keep at least one active owner.',
      unknown_role: 'This role no longer exists.',
      invalid_current_password: 'The current password is incorrect.',
      password_unchanged: 'The new password must differ from the current one.',
      password_policy: 'This password does not meet the password rules.',
      mfa_unsupported: 'This account requires two-step verification, which is not available yet.',
    },
  },

  admin: {
    brand: 'Nuvora back office',
    nav: {
      workspace: 'Workspace',
      team: 'Team',
      store: 'Store',
      overview: 'Overview',
      users: 'Users',
      roles: 'Roles and permissions',
      modules: 'Store modules',
      account: 'My account',
    },
    userMenu: {
      account: 'My account',
      storefront: 'View the store',
      signOut: 'Sign out',
      signingOut: 'Signing out',
    },
    breadcrumbRoot: 'Back office',
    forbidden: {
      title: 'You do not have access to this page',
      body: 'Your role does not include the permission this page requires. Ask a store owner if you need it.',
      action: 'Go to the overview',
    },
    loadError: {
      title: 'This could not be loaded',
    },

    overview: {
      title: 'Overview',
      greeting: 'Welcome back, {name}',
      lead: 'Team, access and security at a glance. Sales figures will appear here once the order module is connected.',
      teamCard: 'Team members',
      teamHint: 'Back-office accounts',
      rolesCard: 'Roles',
      rolesHint: 'With configurable permissions',
      sessionsCard: 'Your active sessions',
      sessionsHint: 'Devices signed in to your account',
      apiCard: 'API status',
      apiOnline: 'Online',
      apiOffline: 'Unreachable',
      apiHint: 'Checked just now',
      accessTitle: 'Your access',
      accessRole: 'Role',
      accessPermissions: 'Permissions',
      accessPermissionsValue: '{count} of {total}',
      accessLastLogin: 'Last sign-in',
      accessManage: 'Manage my account',
      modulesTitle: 'Store modules',
      modulesBody:
        '{live} back-office areas are connected to the API. {planned} more are waiting for their backend module.',
      modulesAction: 'See module status',
      quickTitle: 'Shortcuts',
      quickNewUser: 'Add a team member',
      quickRoles: 'Review permissions',
      quickSecurity: 'Check my sessions',
    },

    users: {
      title: 'Users',
      lead: 'The people who can sign in to the back office.',
      create: 'New user',
      searchPlaceholder: 'Search by name or email',
      searchLabel: 'Search users',
      filterRole: 'Role',
      allRoles: 'All roles',
      filterStatus: 'Status',
      allStatuses: 'All statuses',
      active: 'Active',
      inactive: 'Inactive',
      clearFilters: 'Clear filters',
      total: '{count} users',
      columns: {
        user: 'User',
        role: 'Role',
        status: 'Status',
        lastLogin: 'Last sign-in',
        created: 'Created',
        actions: 'Actions',
      },
      you: 'You',
      emptyTitle: 'No user matches these filters',
      emptyBody: 'Try another search, or clear the filters.',
      rowActions: 'Actions for {name}',
      actions: {
        view: 'View details',
        edit: 'Edit profile',
        changeRole: 'Change role',
        resetPassword: 'Set a new password',
        deactivate: 'Deactivate',
        activate: 'Activate',
        revokeSessions: 'Sign out everywhere',
        delete: 'Delete',
      },
      detail: {
        title: 'User details',
        email: 'Email',
        phone: 'Phone',
        language: 'Language',
        role: 'Role',
        status: 'Status',
        lastLogin: 'Last sign-in',
        created: 'Created',
        updated: 'Last updated',
        noPhone: 'Not provided',
      },
      form: {
        createTitle: 'New user',
        createLead: 'The account is active immediately. Share the password with its owner through a safe channel.',
        editTitle: 'Edit profile',
        editLead: 'Changing the email signs the user out of every device.',
        fullName: 'Full name',
        email: 'Email',
        phone: 'Phone',
        phoneHint: 'International format, for example +213 555 12 34 56.',
        language: 'Language',
        role: 'Role',
        rolePlaceholder: 'Choose a role',
        roleHint: 'You can assign only roles whose permissions you hold yourself.',
        password: 'Initial password',
        submitCreate: 'Create user',
        submitEdit: 'Save changes',
      },
      languages: { fr: 'French', ar: 'Arabic' },
      roleDialog: {
        title: 'Change role',
        lead: 'Choose the new role for {name}. It applies on their next request.',
        submit: 'Change role',
      },
      passwordDialog: {
        title: 'Set a new password',
        lead: '{name} is signed out of every device and must use the new password.',
        newPassword: 'New password',
        submit: 'Set password',
      },
      confirm: {
        deactivateTitle: 'Deactivate {name}?',
        deactivateBody: 'They are signed out immediately and cannot sign in until reactivated.',
        deactivateAction: 'Deactivate',
        revokeTitle: 'Sign {name} out everywhere?',
        revokeBody: 'Every device signed in to this account is disconnected.',
        revokeAction: 'Sign out everywhere',
        deleteTitle: 'Delete {name}?',
        deleteBody:
          'The account is removed from the back office and signed out. Its email address cannot be reused for a new account.',
        deleteAction: 'Delete user',
      },
      toast: {
        created: 'User created',
        updated: 'Profile saved',
        activated: 'User activated',
        deactivated: 'User deactivated',
        roleChanged: 'Role changed',
        passwordReset: 'Password set',
        sessionsRevoked: 'User signed out everywhere',
        deleted: 'User deleted',
      },
    },

    roles: {
      title: 'Roles and permissions',
      lead: 'What each role may do. Changes apply on the next request of everyone holding the role.',
      members: '{count} members',
      systemRole: 'System role',
      protectedNote: 'The owner role always holds every permission and cannot be edited.',
      ownRoleNote: 'You cannot edit the role you hold yourself.',
      readOnlyNote: 'You can view this role but not change it.',
      cannotGrant: 'You can only grant permissions you hold yourself.',
      granted: '{count} of {total} permissions',
      groupGranted: '{count} of {total}',
      pendingChanges: '{count} unsaved changes',
      discard: 'Discard',
      save: 'Save permissions',
      saved: 'Permissions saved',
      selectRole: 'Roles',
      emptyTitle: 'No role to show',
      permissionGroups,
      permissions,
      roleNames: {
        owner: 'Owner',
        administrator: 'Administrator',
        order_manager: 'Order manager',
        inventory_manager: 'Inventory manager',
        marketing_manager: 'Marketing manager',
      },
    },

    account: {
      title: 'My account',
      lead: 'Your profile, your password and the devices signed in to your account.',
      profileTitle: 'Profile',
      profileNote: 'Your profile is managed by a user administrator.',
      fullName: 'Full name',
      email: 'Email',
      phone: 'Phone',
      language: 'Language',
      role: 'Role',
      lastLogin: 'Last sign-in',
      noPhone: 'Not provided',
      passwordTitle: 'Password',
      passwordLead: 'Changing your password signs you out of every other device.',
      currentPassword: 'Current password',
      newPassword: 'New password',
      confirmPassword: 'Confirm the new password',
      passwordRules: 'Password rules',
      changePassword: 'Change password',
      passwordChanged: 'Password changed',
      sessionsTitle: 'Signed-in devices',
      sessionsLead: 'Sign out any device you do not recognise.',
      thisDevice: 'This device',
      unknownDevice: 'Unknown device',
      deviceOn: '{browser} on {os}',
      ipAddress: 'IP address',
      signedIn: 'Signed in',
      expires: 'Expires',
      revoke: 'Sign out',
      revokeLabel: 'Sign out {device}',
      revoked: 'Device signed out',
      signOutAll: 'Sign out of every device',
      signOutAllTitle: 'Sign out of every device?',
      signOutAllBody: 'This includes the device you are using now. You will need to sign in again.',
      signOutAllAction: 'Sign out everywhere',
    },

    modules: {
      title: 'Store modules',
      lead: 'Which parts of the back office are connected to the API, and which are waiting for their backend module.',
      live: 'Connected',
      planned: 'Awaiting backend',
      liveTitle: 'Connected to the API',
      liveItems: {
        users: 'Users',
        roles: 'Roles and permissions',
        account: 'Account and sessions',
      },
      open: 'Open',
      detailLead:
        'This module has no working API module yet, so nothing can be managed from this screen. It will be enabled once the backend is delivered.',
      modelsTitle: 'Database tables ready',
      modelsNone: 'No dedicated table. This module reads from other modules.',
      permissionsTitle: 'Permissions reserved',
      permissionsNone: 'No permission is reserved for this module yet.',
      missingTitle: 'What is missing',
      missingBody: 'A NestJS module exposing REST endpoints for this area in apps/api.',
      backToModules: 'All modules',
      areas: plannedAreas,
      items: plannedModules,
    },
  },
};

export type Dictionary = typeof en;
