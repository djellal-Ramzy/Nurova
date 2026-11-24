import type { PermissionKey } from '@nuvora/contracts';

/**
 * What the NestJS API actually implements today (audited against apps/api).
 *
 * This file is the single switch between "working" and "awaiting backend".
 * Nothing in the UI may present a feature as operational unless it is listed
 * as available here, and it may only be listed once its API module exists.
 *
 * To ship a module: build its feature folder against the real endpoints,
 * add its route, then move its key out of PLANNED_ADMIN_MODULES (or flip the
 * storefront flag). No other file needs to learn that the module is live.
 */

export const STOREFRONT_FEATURES = {
  /** Needs a public (unauthenticated) catalogue API. GET /api/products is staff-only and returns 500. */
  catalog: false,
  /** Needs a search endpoint over product translations. */
  search: false,
  /** Needs the guest cart API (carts / cart_items tables exist, no module). */
  cart: false,
  /** Needs checkout, shipping-rate and payment-method endpoints. */
  checkout: false,
  /** Needs an order lookup endpoint with its verification mechanism. */
  orderTracking: false,
} as const satisfies Record<string, boolean>;

export type StorefrontFeature = keyof typeof STOREFRONT_FEATURES;

export const PLANNED_MODULE_AREAS = ['catalog', 'sales', 'growth', 'operations'] as const;
export type PlannedModuleArea = (typeof PLANNED_MODULE_AREAS)[number];

type PlannedModule = {
  area: PlannedModuleArea;
  /** Prisma models already migrated for this module (packages/database). */
  models: readonly string[];
  /** Permission keys already reserved in @nuvora/contracts for this module. */
  permissions: readonly PermissionKey[];
};

/**
 * Back-office modules whose database tables and permissions exist but which
 * have no working controller in apps/api yet.
 */
export const PLANNED_ADMIN_MODULES = {
  products: {
    area: 'catalog',
    models: [
      'Product',
      'ProductTranslation',
      'ProductOption',
      'ProductOptionValue',
      'ProductVariant',
      'ProductMedia',
      'BundleItem',
      'QuantityTier',
    ],
    permissions: ['products.read', 'products.write', 'products.publish', 'products.delete'],
  },
  categories: {
    area: 'catalog',
    models: ['Category', 'CategoryTranslation', 'Collection', 'CollectionTranslation', 'Tag'],
    permissions: ['products.read', 'products.write'],
  },
  inventory: {
    area: 'catalog',
    models: ['InventoryLocation', 'InventoryItem', 'StockMovement', 'StockReservation'],
    permissions: ['inventory.read', 'inventory.adjust'],
  },
  orders: {
    area: 'sales',
    models: ['Cart', 'CartItem', 'Order', 'OrderItem', 'OrderStatusHistory', 'Invoice', 'Return'],
    permissions: ['orders.read', 'orders.write', 'orders.confirm', 'orders.cancel', 'orders.export'],
  },
  customers: {
    area: 'sales',
    models: ['Customer', 'CustomerAddress', 'CustomerNote', 'CustomerRiskProfile', 'WatchlistEntry'],
    permissions: ['customers.read', 'customers.write', 'customers.manage_risk'],
  },
  shipping: {
    area: 'sales',
    models: ['Wilaya', 'Commune', 'StopDesk', 'DeliveryProvider', 'ShippingRate', 'Shipment'],
    permissions: ['shipping.read', 'shipping.manage'],
  },
  payments: {
    area: 'sales',
    models: ['Payment', 'PaymentTransaction', 'Payout', 'PayoutLine'],
    permissions: ['payouts.read', 'payouts.reconcile'],
  },
  discounts: {
    area: 'growth',
    models: ['Discount', 'Coupon', 'CouponRedemption', 'OrderDiscount'],
    permissions: ['discounts.read', 'discounts.write'],
  },
  marketing: {
    area: 'growth',
    models: ['TrackingIntegration', 'OrderAttribution', 'MarketingEvent', 'AdSpend', 'LandingPage'],
    permissions: ['marketing.read', 'marketing.manage'],
  },
  reviews: {
    area: 'growth',
    models: ['Review'],
    permissions: ['reviews.moderate'],
  },
  content: {
    area: 'growth',
    models: ['Page', 'PageTranslation', 'HomepageSection'],
    permissions: ['content.read', 'content.write'],
  },
  reports: {
    area: 'operations',
    models: [],
    permissions: ['reports.read', 'reports.financial'],
  },
  notifications: {
    area: 'operations',
    models: ['NotificationTemplate', 'NotificationRule', 'NotificationMessage', 'AdminNotification'],
    permissions: [],
  },
  settings: {
    area: 'operations',
    models: ['StoreSetting', 'IntegrationCredential'],
    permissions: ['settings.read', 'settings.write', 'integrations.manage'],
  },
  audit: {
    area: 'operations',
    models: ['AuditLog'],
    permissions: ['audit.read'],
  },
} as const satisfies Record<string, PlannedModule>;

export type PlannedModuleKey = keyof typeof PLANNED_ADMIN_MODULES;

// Object.keys widens to string[]; the keys are exactly PlannedModuleKey by construction.
export const PLANNED_MODULE_KEYS = Object.keys(PLANNED_ADMIN_MODULES) as PlannedModuleKey[];

export const isPlannedModuleKey = (value: string): value is PlannedModuleKey =>
  value in PLANNED_ADMIN_MODULES;

/** Back-office areas that are fully wired to the API. */
export const LIVE_ADMIN_MODULES = ['users', 'roles', 'account'] as const;
