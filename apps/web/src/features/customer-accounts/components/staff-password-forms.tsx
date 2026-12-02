'use client';

import type { ReactNode } from 'react';
import { EmailRequestForm, ResetPasswordForm } from '@/features/customer-auth/components/email-link-forms';
import { useI18n } from '@/i18n/i18n-provider';
import { requestStaffPasswordReset, resetStaffPassword } from '../api';

/** Same neutral answer for any address: only the owner ever receives a link. */
export const StaffForgotPasswordForm = (): ReactNode => {
  const { t } = useI18n();
  return <EmailRequestForm submitLabel={t.auth.forgot.submit} sentMessage={t.auth.forgot.sent} send={requestStaffPasswordReset} />;
};

export const StaffResetPasswordForm = (): ReactNode => {
  const { t } = useI18n();
  return (
    <ResetPasswordForm reset={resetStaffPassword} signInPath="/login" submitLabel={t.auth.reset.submit} doneMessage={t.auth.reset.done} />
  );
};
