import type { PasswordViolation } from '@nuvora/validation';

/** Business error codes the API adds to Nest's error body (see docs/architecture/AUTH.md). */
export const API_ERROR_CODES = [
  'email_taken',
  'last_active_owner',
  'unknown_role',
  'invalid_current_password',
  'password_unchanged',
  'password_policy',
  'mfa_unsupported',
  'email_not_verified',
  'invalid_or_expired_token',
  'onboarding_required',
  'recent_sign_in_required',
  'already_verified',
  'invalid_unsubscribe_link',
  'verification_password_mismatch',
  'slug_taken',
  'code_taken',
  'publish_requirements',
  'insufficient_stock',
  'delta_or_set_to',
  'category_cycle',
  'category_not_empty',
  'duplicate_attribute',
  'unknown_attribute',
  'options_not_allowed',
  'duplicate_option_code',
  'attribute_in_use',
  'option_in_use',
  'arabic_required',
  'unknown_locale',
  'several_primary',
  'duplicate_category',
  'unknown_category',
  'related_self',
  'unknown_product',
  'no_variants',
  'duplicate_option',
  'option_without_values',
  'duplicate_value',
  'duplicate_value_ref',
  'default_variant_only',
  'invalid_combination',
  'duplicate_combination',
  'sku_taken',
  'duplicate_variant',
  'unknown_option',
  'unknown_value',
  'unknown_variant',
  'unknown_media',
  'dropped_variant_has_stock',
  'inventory_adjust_required',
  'wrong_kind',
  'attribute_not_offered',
  'unknown_upload',
  'already_attached',
  'foreign_folder',
  'upload_missing',
  'format_not_allowed',
  'too_large',
  'media_order_mismatch',
  'media_storage_disabled',
  'not_for_sale',
  'out_of_stock',
  'line_limit',
  'csrf',
  'unknown_page',
  'page_not_found',
  'invalid_section',
  'invalid_schedule',
  'singleton_kind',
  'already_configured',
  'order_mismatch',
  'section_not_found',
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

/** Status 0 means the request never got an HTTP answer (offline, DNS, CORS). */
export const NETWORK_ERROR_STATUS = 0;

const STATUS_BAD_REQUEST = 400;
const STATUS_UNAUTHORIZED = 401;
const STATUS_FORBIDDEN = 403;
const STATUS_NOT_FOUND = 404;
const STATUS_CONFLICT = 409;
const STATUS_TOO_MANY_REQUESTS = 429;

export const HttpStatus = {
  badRequest: STATUS_BAD_REQUEST,
  unauthorized: STATUS_UNAUTHORIZED,
  forbidden: STATUS_FORBIDDEN,
  notFound: STATUS_NOT_FOUND,
  conflict: STATUS_CONFLICT,
  tooManyRequests: STATUS_TOO_MANY_REQUESTS,
} as const;

type ApiErrorDetails = {
  status: number;
  /** Human-readable messages from the API (class-validator returns several). */
  messages: readonly string[];
  code: ApiErrorCode | null;
  violations: readonly PasswordViolation[];
  /** Extra fields of the error body (e.g. `missing` of publish_requirements, `skus`). */
  extras?: Readonly<Record<string, unknown>>;
};

/** Every failed API call surfaces as this error, never as a silent fallback. */
export class ApiError extends Error {
  readonly status: number;
  readonly messages: readonly string[];
  readonly code: ApiErrorCode | null;
  readonly violations: readonly PasswordViolation[];
  readonly extras: Readonly<Record<string, unknown>>;

  constructor(details: ApiErrorDetails, options?: { cause?: unknown }) {
    super(details.messages.join(' ') || `HTTP ${details.status}`, options);
    this.name = 'ApiError';
    this.status = details.status;
    this.messages = details.messages;
    this.code = details.code;
    this.violations = details.violations;
    this.extras = details.extras ?? {};
  }

  /** A string-list extra of the body, e.g. `listExtra('missing')`; empty when absent. */
  listExtra(key: string): string[] {
    const value = this.extras[key];
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  }

  get isNetworkError(): boolean {
    return this.status === NETWORK_ERROR_STATUS;
  }
}

const PASSWORD_VIOLATIONS: readonly PasswordViolation[] = [
  'too_short',
  'too_long',
  'not_enough_character_classes',
  'contains_personal_info',
  'too_common',
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isApiErrorCode = (value: unknown): value is ApiErrorCode =>
  typeof value === 'string' && (API_ERROR_CODES as readonly string[]).includes(value);

const isPasswordViolation = (value: unknown): value is PasswordViolation =>
  typeof value === 'string' && (PASSWORD_VIOLATIONS as readonly string[]).includes(value);

const readMessages = (message: unknown): string[] => {
  if (typeof message === 'string') return [message];
  if (Array.isArray(message)) return message.filter((item): item is string => typeof item === 'string');
  return [];
};

/** Narrows an unknown error body (Nest's shape plus our `code` and `violations`). */
export const parseApiError = (status: number, body: unknown): ApiError => {
  if (!isRecord(body)) return new ApiError({ status, messages: [], code: null, violations: [] });
  const violations = Array.isArray(body.violations) ? body.violations.filter(isPasswordViolation) : [];
  return new ApiError({
    status,
    messages: readMessages(body.message),
    code: isApiErrorCode(body.code) ? body.code : null,
    violations,
    extras: body,
  });
};

export const networkError = (cause: unknown): ApiError =>
  new ApiError({ status: NETWORK_ERROR_STATUS, messages: [], code: null, violations: [] }, { cause });
