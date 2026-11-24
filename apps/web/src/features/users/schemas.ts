import { z } from 'zod';
import type { Dictionary } from '@/i18n/dictionaries';
import { USER_LOCALES } from './api';

/** Same limits as apps/api/src/modules/users/dto/users.dto.ts; the API re-validates everything. */
const MIN_NAME_LENGTH = 2;
const MAX_NAME_LENGTH = 120;
const MAX_EMAIL_LENGTH = 254;
const MAX_PASSWORD_INPUT_LENGTH = 256;

// Same pattern as the API's PHONE_FORMAT: optional "+", 8–15 digits, single spaces allowed.
// Matches "+213 555 12 34 56" and "0555123456"; rejects "phone" and "+21".
// https://regex101.com/?flavor=javascript&regex=%5E%5C%2B%3F%5B0-9%5D(%3F%3A%20%3F%5B0-9%5D)%7B7%2C14%7D%24&flags=gm&testString=%2B213%20555%2012%2034%2056%0A0555123456%0Aphone%0A%2B21
const PHONE_FORMAT = /^\+?[0-9](?: ?[0-9]){7,14}$/;

const fullName = (t: Dictionary) =>
  z
    .string()
    .trim()
    .min(MIN_NAME_LENGTH, t.validation.nameTooShort.replace('{min}', String(MIN_NAME_LENGTH)))
    .max(MAX_NAME_LENGTH, t.validation.nameTooLong.replace('{max}', String(MAX_NAME_LENGTH)));

const email = (t: Dictionary) =>
  z
    .string()
    .trim()
    .min(1, t.validation.required)
    .max(MAX_EMAIL_LENGTH, t.validation.emailTooLong)
    .pipe(z.email(t.validation.email));

/** Empty input means "no phone". */
const phone = (t: Dictionary) =>
  z
    .string()
    .trim()
    .refine((value) => !value || PHONE_FORMAT.test(value), t.validation.phone);

export const createUserSchema = (t: Dictionary) =>
  z.object({
    fullName: fullName(t),
    email: email(t),
    phone: phone(t),
    locale: z.enum(USER_LOCALES),
    roleId: z.string().min(1, t.validation.required),
    password: z.string().min(1, t.validation.required).max(MAX_PASSWORD_INPUT_LENGTH),
  });

export type CreateUserValues = z.infer<ReturnType<typeof createUserSchema>>;

export const editUserSchema = (t: Dictionary) =>
  z.object({
    fullName: fullName(t),
    email: email(t),
    phone: phone(t),
    locale: z.enum(USER_LOCALES),
  });

export type EditUserValues = z.infer<ReturnType<typeof editUserSchema>>;

export const newPasswordSchema = (t: Dictionary) =>
  z.object({
    newPassword: z.string().min(1, t.validation.required).max(MAX_PASSWORD_INPUT_LENGTH),
  });

export type NewPasswordValues = z.infer<ReturnType<typeof newPasswordSchema>>;
