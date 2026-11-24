import type { Dictionary } from '@/i18n/dictionaries';
import { ApiError, HttpStatus } from '@/services/api/api-error';

type ErrorCopy = Dictionary['errors'];

const MESSAGE_BY_STATUS: Readonly<Record<number, (copy: ErrorCopy) => string>> = {
  [HttpStatus.badRequest]: (copy) => copy.validation,
  [HttpStatus.unauthorized]: (copy) => copy.unauthorized,
  [HttpStatus.forbidden]: (copy) => copy.forbidden,
  [HttpStatus.notFound]: (copy) => copy.notFound,
  [HttpStatus.conflict]: (copy) => copy.conflict,
  [HttpStatus.tooManyRequests]: (copy) => copy.rateLimited,
};

/**
 * Localized, user-facing message for any thrown value. Business codes win,
 * then the HTTP status; the raw API text is never shown because it is English-only.
 */
export const errorMessage = (error: unknown, copy: ErrorCopy): string => {
  if (!(error instanceof ApiError)) return copy.unexpected;
  if (error.isNetworkError) return copy.network;
  if (error.code) return copy.codes[error.code];
  return MESSAGE_BY_STATUS[error.status]?.(copy) ?? copy.unexpected;
};
