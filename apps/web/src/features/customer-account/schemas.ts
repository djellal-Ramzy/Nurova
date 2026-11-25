import { CUSTOMER_LOCALES } from '@nuvora/contracts';
import { z } from 'zod';
import { algerianPhone, email, passwordPolicyIssue } from '@/features/customer-auth/schemas';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { formatPrice } from '@/i18n/format';

/** Same limits as the API's customer-account DTOs. */
const MAX_NAME_LENGTH = 100;
const MAX_ADDRESS_LENGTH = 200;
const MAX_PASSWORD_INPUT_LENGTH = 256;

const optionalText = (t: Dictionary) =>
  z.string().trim().max(MAX_ADDRESS_LENGTH, t.validation.nameTooLong.replace('{max}', String(MAX_ADDRESS_LENGTH)));

export const createProfileSchema = (t: Dictionary) =>
  z.object({
    fullName: z.string().trim().min(1, t.validation.required).max(MAX_NAME_LENGTH, t.validation.nameTooLong.replace('{max}', String(MAX_NAME_LENGTH))),
    phone: algerianPhone(t),
    locale: z.enum(CUSTOMER_LOCALES),
  });

export type ProfileValues = z.input<ReturnType<typeof createProfileSchema>>;

/** Select inputs give strings: "" means "none". */
export const createAddressSchema = (t: Dictionary) =>
  z.object({
    wilayaId: z
      .string()
      .min(1, t.validation.required)
      .transform((value) => Number(value)),
    communeId: z.string().transform((value) => (value ? Number(value) : null)),
    addressLine: optionalText(t),
    landmark: optionalText(t),
    isDefault: z.boolean(),
  });

export type AddressValues = z.input<ReturnType<typeof createAddressSchema>>;
export type AddressOutput = z.output<ReturnType<typeof createAddressSchema>>;

export const createChangeEmailSchema = (t: Dictionary) =>
  z.object({ newEmail: email(t), password: z.string().min(1, t.validation.required).max(MAX_PASSWORD_INPUT_LENGTH) });

export type ChangeEmailValues = z.infer<ReturnType<typeof createChangeEmailSchema>>;

export const createChangePasswordSchema = (t: Dictionary) =>
  z
    .object({
      currentPassword: z.string().min(1, t.validation.required).max(MAX_PASSWORD_INPUT_LENGTH),
      newPassword: z.string().min(1, t.validation.required).max(MAX_PASSWORD_INPUT_LENGTH),
      confirm: z.string().min(1, t.validation.required),
    })
    .superRefine((values, ctx) => {
      passwordPolicyIssue(values.newPassword, {}, t, 'newPassword', ctx);
      if (values.newPassword !== values.confirm) ctx.addIssue({ code: 'custom', message: t.validation.passwordsDiffer, path: ['confirm'] });
      if (values.newPassword === values.currentPassword) {
        ctx.addIssue({ code: 'custom', message: t.validation.passwordSame, path: ['newPassword'] });
      }
    });

export type ChangePasswordValues = z.infer<ReturnType<typeof createChangePasswordSchema>>;

/** An account created with Google has no password: a recent sign-in confirms it instead (API side). */
export const createDeleteAccountSchema = (t: Dictionary, hasPassword: boolean) =>
  z.object({
    password: hasPassword ? z.string().min(1, t.validation.required).max(MAX_PASSWORD_INPUT_LENGTH) : z.string().max(MAX_PASSWORD_INPUT_LENGTH),
  });

export type DeleteAccountValues = z.infer<ReturnType<typeof createDeleteAccountSchema>>;

/** Order totals arrive as decimal strings ("4500.00"), never floats from the API. */
export const formatOrderTotal = (locale: Locale, total: string): string => formatPrice(locale, Number(total));
