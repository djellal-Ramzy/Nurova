/**
 * Back-office RBAC catalog.
 *
 * Permission keys are the contract between the API (which enforces them) and
 * the admin UI (which only uses them to show or hide controls). The database
 * `permissions` table is seeded from this list; the API never trusts a key it
 * does not find in the database.
 */

export const PERMISSION_CATALOG = {
  users: {
    'users.read': 'View back-office users',
    'users.write': 'Create users and edit their profile',
    'users.manage_status': 'Activate or deactivate users',
    'users.assign_role': 'Change the role of a user',
    'users.reset_password': 'Set a new password for another user',
    'users.delete': 'Delete (soft) back-office users',
  },
  roles: {
    'roles.read': 'View roles and permissions',
    'roles.manage': 'Grant or revoke permissions on roles',
  },
  sessions: {
    'sessions.manage': "Revoke other users' sessions",
  },
  audit: {
    'audit.read': 'Read the audit log',
  },
  orders: {
    'orders.read': 'View orders',
    'orders.write': 'Edit orders',
    'orders.confirm': 'Work the confirmation queue',
    'orders.cancel': 'Cancel orders',
    'orders.export': 'Export orders',
  },
  products: {
    'products.read': 'View the catalog',
    'products.write': 'Create and edit products',
    'products.publish': 'Publish or archive products',
    'products.delete': 'Delete products',
  },
  inventory: {
    'inventory.read': 'View stock levels and movements',
    'inventory.adjust': 'Adjust stock',
  },
  customers: {
    'customers.read': 'View customers',
    'customers.write': 'Edit customers',
    'customers.manage_risk': 'Manage risk overrides and the watchlist',
  },
  shipping: {
    'shipping.read': 'View shipments and carriers',
    'shipping.manage': 'Create shipments and manage carriers and rates',
  },
  payouts: {
    'payouts.read': 'View COD payouts',
    'payouts.reconcile': 'Reconcile COD payouts',
  },
  discounts: {
    'discounts.read': 'View promotions and coupons',
    'discounts.write': 'Manage promotions and coupons',
  },
  marketing: {
    'marketing.read': 'View marketing data and ad spend',
    'marketing.manage': 'Manage tracking, landing pages and ad spend',
  },
  content: {
    'content.read': 'View pages and homepage sections',
    'content.write': 'Edit pages and homepage sections',
  },
  reviews: {
    'reviews.moderate': 'Moderate product reviews',
  },
  reports: {
    'reports.read': 'View operational reports',
    'reports.financial': 'View financial reports (margins, P&L)',
  },
  settings: {
    'settings.read': 'View store settings',
    'settings.write': 'Edit store settings',
    'integrations.manage': 'Manage integration credentials',
  },
} as const satisfies Record<string, Record<string, string>>;

type Catalog = typeof PERMISSION_CATALOG;
export type PermissionGroup = keyof Catalog;
export type PermissionKey = { [G in PermissionGroup]: keyof Catalog[G] }[PermissionGroup] & string;

export type PermissionDefinition = {
  key: PermissionKey;
  group: PermissionGroup;
  description: string;
};

export const PERMISSION_DEFINITIONS: readonly PermissionDefinition[] = Object.entries(
  PERMISSION_CATALOG,
).flatMap(([group, entries]) =>
  Object.entries(entries).map(([key, description]) => ({
    key: key as PermissionKey,
    group: group as PermissionGroup,
    description,
  })),
);

export const ALL_PERMISSION_KEYS: readonly PermissionKey[] = PERMISSION_DEFINITIONS.map(
  (definition) => definition.key,
);

export const isPermissionKey = (value: string): value is PermissionKey =>
  (ALL_PERMISSION_KEYS as readonly string[]).includes(value);

export const SYSTEM_ROLE_KEYS = [
  'owner',
  'administrator',
  'order_manager',
  'inventory_manager',
  'marketing_manager',
] as const;
export type SystemRoleKey = (typeof SYSTEM_ROLE_KEYS)[number];

/** The owner role always holds every permission and cannot be edited. */
export const OWNER_ROLE_KEY = 'owner' satisfies SystemRoleKey;

type SystemRoleDefinition = {
  key: SystemRoleKey;
  name: string;
  /** Permissions granted when the role is first created (or when a permission is first introduced). */
  defaultPermissions: readonly PermissionKey[];
};

const allExcept = (...excluded: PermissionKey[]): PermissionKey[] =>
  ALL_PERMISSION_KEYS.filter((key) => !excluded.includes(key));

export const SYSTEM_ROLES: readonly SystemRoleDefinition[] = [
  { key: 'owner', name: 'Owner', defaultPermissions: ALL_PERMISSION_KEYS },
  {
    key: 'administrator',
    name: 'Administrator',
    defaultPermissions: allExcept('roles.manage', 'integrations.manage'),
  },
  {
    key: 'order_manager',
    name: 'Order manager',
    defaultPermissions: [
      'orders.read',
      'orders.write',
      'orders.confirm',
      'orders.cancel',
      'orders.export',
      'customers.read',
      'customers.write',
      'shipping.read',
      'shipping.manage',
      'products.read',
      'inventory.read',
      'reports.read',
    ],
  },
  {
    key: 'inventory_manager',
    name: 'Inventory manager',
    defaultPermissions: [
      'products.read',
      'products.write',
      'inventory.read',
      'inventory.adjust',
      'orders.read',
      'shipping.read',
      'reports.read',
    ],
  },
  {
    key: 'marketing_manager',
    name: 'Marketing manager',
    defaultPermissions: [
      'products.read',
      'discounts.read',
      'discounts.write',
      'marketing.read',
      'marketing.manage',
      'content.read',
      'content.write',
      'reviews.moderate',
      'customers.read',
      'reports.read',
    ],
  },
];
