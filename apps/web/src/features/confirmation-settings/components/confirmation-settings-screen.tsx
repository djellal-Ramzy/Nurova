'use client';

import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { AdminPageHeader } from '@/features/admin/components/admin-page-header';
import { hasPermission, useCurrentUser } from '@/features/auth/use-session';
import { useI18n } from '@/i18n/i18n-provider';
import { settingsApi, settingsKeys } from '../api';
import { SettingsCard } from './settings-card';

/**
 * Settings → Order confirmation: staff confirmation (call queue, expiry),
 * phone verification and automatic confirmation — three separate settings,
 * one card each. Phone verification's mode stays off while no SMS or
 * WhatsApp channel is enabled (the API refuses it too).
 */
export const ConfirmationSettingsScreen = (): ReactNode => {
  const { t } = useI18n();
  const copy = t.admin.confirmationSettings;
  const canWrite = hasPermission(useCurrentUser(), 'settings.write');
  const messaging = useQuery({ queryKey: settingsKeys.namespace('notifications'), queryFn: () => settingsApi.get('notifications') });
  const noChannel = messaging.data !== undefined && !messaging.data.values.smsEnabled && !messaging.data.values.whatsappEnabled;

  return (
    <>
      <AdminPageHeader title={copy.title} lead={copy.lead} />
      <div className="flex flex-col gap-6">
        <SettingsCard namespace="confirmation" copy={copy.confirmation} canWrite={canWrite} />
        <SettingsCard namespace="phone_verification" copy={copy.phone_verification} canWrite={canWrite} locked={noChannel ? { keys: ['mode'], reason: copy.phone_verification.noProvider } : undefined} />
        <SettingsCard namespace="auto_confirmation" copy={copy.auto_confirmation} canWrite={canWrite} />
      </div>
    </>
  );
};
