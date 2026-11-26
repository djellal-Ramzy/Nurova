import type { CurrentUserResponse } from '@nuvora/contracts';
import { hasPermission } from '@/features/auth/use-session';

export type ProductActions = { edit: boolean; publish: boolean; remove: boolean };

/** UI only: hides what the API would refuse (it enforces the same keys). */
export const productActions = (user: Pick<CurrentUserResponse, 'permissions'>): ProductActions => ({
  edit: hasPermission(user, 'products.write'),
  publish: hasPermission(user, 'products.publish'),
  remove: hasPermission(user, 'products.delete'),
});

/** Stock in the editor: editable with inventory.adjust, shown with inventory.read, hidden otherwise. */
export const stockAccess = (user: Pick<CurrentUserResponse, 'permissions'>): 'edit' | 'read' | 'none' => {
  if (hasPermission(user, 'inventory.adjust')) return 'edit';
  return hasPermission(user, 'inventory.read') ? 'read' : 'none';
};
