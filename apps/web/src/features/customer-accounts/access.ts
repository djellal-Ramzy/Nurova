import type { CurrentUserResponse } from '@nuvora/contracts';
import { hasPermission } from '@/features/auth/use-session';

/** UI only: hides actions the API would refuse (it enforces customers.write itself). */
export const canManageCustomerAccounts = (user: Pick<CurrentUserResponse, 'permissions'>): boolean =>
  hasPermission(user, 'customers.write');
