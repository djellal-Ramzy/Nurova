import { DEFAULT_PASSWORD_POLICY, normalizeAlgerianPhone, validatePassword } from '@nuvora/validation';
import { z } from 'zod';
import type { Dictionary } from '@/i18n/dictionaries';

/** Same limits as the API's customer DTOs; the API re-validates everything. */
const MAX_NAME_LENGTH = 100;
const MAX_EMAIL_LENGTH = 254;
const MAX_PASSWORD_INPUT_LENGTH = 256;

export const email = (t: Dictionary) =>
  z.string().trim().min(1, t.validation.required).max(MAX_EMAIL_LENGTH, t.validation.emailTooLong).pipe(z.email(t.validation.email));

/** Empty means "no phone"; anything else must be Algerian and becomes +213…. */
export const algerianPhone = (t: Dictionary) =>
  z
    .string()
    .trim()
    .refine((value) => !value || normalizeAlgerianPhone(value) !== null, t.validation.algerianPhone)
    .transform((value) => (value ? (normalizeAlgerianPhone(value) ?? value) : ''));

/** The policy rules shown under the field (PasswordPolicyHints); one summary message here. */
export const passwordPolicyIssue = (
  password: string,
  context: { email?: string; fullName?: string },
  t: Dictionary,
  path: string,
  ctx: z.RefinementCtx,
): void => {
  if (validatePassword(password, DEFAULT_PASSWORD_POLICY, context).length) {
    ctx.addIssue({ code: 'custom', message: t.errors.codes.password_policy, path: [path] });
  }
};

export const createSignInSchema = (t: Dictionary) =>
  z.object({ email: email(t), password: z.string().min(1, t.validation.required).max(MAX_PASSWORD_INPUT_LENGTH) });

export type SignInValues = z.infer<ReturnType<typeof createSignInSchema>>;

export const createEmailOnlySchema = (t: Dictionary) => z.object({ email: email(t) });

export type EmailOnlyValues = z.infer<ReturnType<typeof createEmailOnlySchema>>;

export const createRegisterSchema = (t: Dictionary) =>
  z
    .object({
      fullName: z.string().trim().min(1, t.validation.required).max(MAX_NAME_LENGTH, t.validation.nameTooLong.replace('{max}', String(MAX_NAME_LENGTH))),
      email: email(t),
      phone: algerianPhone(t),
      password: z.string().min(1, t.validation.required).max(MAX_PASSWORD_INPUT_LENGTH),
      marketingOptIn: z.boolean(),
      acceptTerms: z.boolean().refine((accepted) => accepted, t.validation.termsRequired),
    })
    .superRefine((values, ctx) => passwordPolicyIssue(values.password, values, t, 'password', ctx));

export type RegisterValues = z.input<ReturnType<typeof createRegisterSchema>>;

export const createResetPasswordSchema = (t: Dictionary) =>
  z
    .object({
      newPassword: z.string().min(1, t.validation.required).max(MAX_PASSWORD_INPUT_LENGTH),
      confirm: z.string().min(1, t.validation.required),
    })
    .superRefine((values, ctx) => {
      passwordPolicyIssue(values.newPassword, {}, t, 'newPassword', ctx);
      if (values.newPassword !== values.confirm) ctx.addIssue({ code: 'custom', message: t.validation.passwordsDiffer, path: ['confirm'] });
    });

export type ResetPasswordValues = z.infer<ReturnType<typeof createResetPasswordSchema>>;

export const createWelcomeSchema = (t: Dictionary) =>
  z.object({
    marketingOptIn: z.boolean(),
    acceptTerms: z.boolean().refine((accepted) => accepted, t.validation.termsRequired),
  });

export type WelcomeValues = z.infer<ReturnType<typeof createWelcomeSchema>>;

/** Message for a storefront page reached after a failed redirect flow (e.g. `?error=google`). */
export const customerAuthNotice = (params: URLSearchParams, t: Dictionary): string | null =>
  params.get('error') === 'google' ? t.customer.google.failed : null;
