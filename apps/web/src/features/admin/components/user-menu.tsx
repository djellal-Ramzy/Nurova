'use client';

import { ChevronsUpDownIcon, LogOutIcon, StoreIcon, UserRoundIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { signOut } from '@/features/auth/session/session-store';
import { useCurrentUser } from '@/features/auth/use-session';
import { localizePath } from '@/i18n/config';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { initials, roleLabel } from '../labels';

export const UserMenu = (): ReactNode => {
  const user = useCurrentUser();
  const { locale, t } = useI18n();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = async (): Promise<void> => {
    setSigningOut(true);
    try {
      await signOut();
      toast.success(t.auth.signedOut);
    } catch (error: unknown) {
      // The local session is cleared regardless (see signOut); tell the user the server call failed.
      toast.error(errorMessage(error, t.errors));
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger render={<SidebarMenuButton size="lg" className="data-popup-open:bg-sidebar-accent" />}>
            <Avatar className="size-8 rounded-lg">
              <AvatarFallback className="rounded-lg bg-sidebar-primary font-semibold text-sidebar-primary-foreground">
                {initials(user.fullName)}
              </AvatarFallback>
            </Avatar>
            <span className="grid flex-1 text-start text-sm leading-tight">
              <span className="truncate font-medium">{user.fullName}</span>
              <span className="truncate text-xs text-muted-foreground">{roleLabel(user.role, t)}</span>
            </span>
            <ChevronsUpDownIcon className="ms-auto size-4" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-(--anchor-width) min-w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="flex flex-col gap-0.5">
                <span className="truncate text-sm font-medium text-foreground">{user.fullName}</span>
                <span dir="ltr" className="truncate text-start text-xs">
                  {user.email}
                </span>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => router.push(localizePath(locale, '/admin/account'))}>
                <UserRoundIcon aria-hidden />
                {t.admin.userMenu.account}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => router.push(localizePath(locale, '/'))}>
                <StoreIcon aria-hidden />
                {t.admin.userMenu.storefront}
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem variant="destructive" disabled={signingOut} onClick={() => void handleSignOut()}>
                <LogOutIcon aria-hidden />
                {signingOut ? t.admin.userMenu.signingOut : t.admin.userMenu.signOut}
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
};
