import type { ReactNode } from 'react';
import { StatusBadge } from '@/components/feedback/status-badge';

type UserStatusBadgeProps = { isActive: boolean; activeLabel: string; inactiveLabel: string };

export const UserStatusBadge = ({ isActive, activeLabel, inactiveLabel }: UserStatusBadgeProps): ReactNode => (
  <StatusBadge tone={isActive ? 'success' : 'neutral'}>{isActive ? activeLabel : inactiveLabel}</StatusBadge>
);
