import type { PermissionKey } from '@nuvora/contracts';
import {
  BarChart3Icon,
  BellIcon,
  ContactIcon,
  CreditCardIcon,
  FileTextIcon,
  FolderTreeIcon,
  LayoutDashboardIcon,
  MegaphoneIcon,
  PackageIcon,
  PhoneCallIcon,
  PhoneIcon,
  PuzzleIcon,
  ScrollTextIcon,
  SettingsIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  ShoppingCartIcon,
  SlidersHorizontalIcon,
  SmileIcon,
  StarIcon,
  TicketPercentIcon,
  TruckIcon,
  Undo2Icon,
  UserRoundIcon,
  UsersIcon,
  type LucideIcon,
} from 'lucide-react';
import {
  PLANNED_ADMIN_MODULES,
  PLANNED_MODULE_KEYS,
  type PlannedModuleKey,
} from '@/config/capabilities';
import type { Dictionary } from '@/i18n/dictionaries';

type AdminCopy = Dictionary['admin'];

export type AdminNavItem = {
  key: string;
  /** Path below /{lang}/admin ('' is the overview). */
  path: string;
  icon: LucideIcon;
  label: (copy: AdminCopy) => string;
  /** Every listed permission is needed to see the item. The API enforces the same keys. */
  permissions: readonly PermissionKey[];
};

export const LIVE_NAV: readonly AdminNavItem[] = [
  { key: 'overview', path: '', icon: LayoutDashboardIcon, label: (c) => c.nav.overview, permissions: [] },
  { key: 'users', path: '/users', icon: UsersIcon, label: (c) => c.nav.users, permissions: ['users.read'] },
  { key: 'roles', path: '/roles', icon: ShieldCheckIcon, label: (c) => c.nav.roles, permissions: ['roles.read'] },
  { key: 'orders', path: '/orders', icon: ShoppingCartIcon, label: (c) => c.orders.nav, permissions: ['orders.read'] },
  { key: 'customers', path: '/customers', icon: ContactIcon, label: (c) => c.customers.nav, permissions: ['customers.read'] },
  { key: 'returns', path: '/returns', icon: Undo2Icon, label: (c) => c.returns.nav, permissions: ['orders.read'] },
  { key: 'callQueue', path: '/call-queue', icon: PhoneIcon, label: (c) => c.callQueue.nav, permissions: ['orders.confirm'] },
  { key: 'risk', path: '/risk', icon: ShieldAlertIcon, label: (c) => c.risk.nav, permissions: ['customers.read'] },
  { key: 'reports', path: '/reports', icon: BarChart3Icon, label: (c) => c.reports.nav, permissions: ['reports.read'] },
  { key: 'products', path: '/products', icon: PackageIcon, label: (c) => c.nav.products, permissions: ['products.read'] },
  { key: 'categories', path: '/categories', icon: FolderTreeIcon, label: (c) => c.nav.categories, permissions: ['products.read'] },
  { key: 'attributes', path: '/attributes', icon: SlidersHorizontalIcon, label: (c) => c.nav.attributes, permissions: ['products.read'] },
  { key: 'discounts', path: '/discounts', icon: TicketPercentIcon, label: (c) => c.discounts.nav, permissions: ['discounts.read'] },
  { key: 'content', path: '/content', icon: FileTextIcon, label: (c) => c.content.nav, permissions: ['content.read'] },
  {
    key: 'customerAccounts',
    path: '/customer-accounts',
    icon: SmileIcon,
    label: (c) => c.nav.customerAccounts,
    permissions: ['customers.read'],
  },
  // The carrier settings are live; shipments and tracking (the "shipping" planned module) arrive later.
  { key: 'shippingSettings', path: '/settings/shipping', icon: TruckIcon, label: (c) => c.shipping.nav, permissions: ['shipping.read'] },
  { key: 'confirmationSettings', path: '/settings/confirmation', icon: PhoneCallIcon, label: (c) => c.confirmationSettings.nav, permissions: ['settings.read'] },
];

export const ACCOUNT_NAV: AdminNavItem = {
  key: 'account',
  path: '/account',
  icon: UserRoundIcon,
  label: (c) => c.nav.account,
  permissions: [],
};

export const MODULES_NAV: AdminNavItem = {
  key: 'modules',
  path: '/modules',
  icon: PuzzleIcon,
  label: (c) => c.nav.modules,
  permissions: [],
};

export const MODULE_ICONS: Readonly<Record<PlannedModuleKey, LucideIcon>> = {
  shipping: TruckIcon,
  payments: CreditCardIcon,
  marketing: MegaphoneIcon,
  reviews: StarIcon,
  notifications: BellIcon,
  settings: SettingsIcon,
  audit: ScrollTextIcon,
};

/**
 * Planned modules appear in the sidebar so staff can see what is coming, each
 * clearly marked as awaiting its backend. A module is shown to people who hold
 * at least one of its reserved permissions (or to everyone when it reserves none).
 */
export const plannedNavFor = (permissions: readonly PermissionKey[]): readonly PlannedModuleKey[] =>
  PLANNED_MODULE_KEYS.filter((key) => {
    const reserved: readonly PermissionKey[] = PLANNED_ADMIN_MODULES[key].permissions;
    return !reserved.length || reserved.some((permission) => permissions.includes(permission));
  });
