import type { PromiseIcon } from '@nuvora/validation';
import {
  BadgeCheckIcon,
  LanguagesIcon,
  LockKeyholeIcon,
  PhoneIcon,
  ReceiptTextIcon,
  ShieldCheckIcon,
  TruckIcon,
  WalletIcon,
  type LucideIcon,
} from 'lucide-react';

/** The icon drawn for each promise icon key (shared by the admin form and the storefront). */
export const PROMISE_ICON_COMPONENTS: Readonly<Record<PromiseIcon, LucideIcon>> = {
  'receipt-text': ReceiptTextIcon,
  'lock-keyhole': LockKeyholeIcon,
  languages: LanguagesIcon,
  'badge-check': BadgeCheckIcon,
  truck: TruckIcon,
  'shield-check': ShieldCheckIcon,
  phone: PhoneIcon,
  wallet: WalletIcon,
};
