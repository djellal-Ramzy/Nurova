import { describe, expect, test } from 'vitest';
import { ApiError, NETWORK_ERROR_STATUS, networkError, parseApiError } from './api-error';
import { buildApiUrl } from './http';

const BAD_REQUEST = 400;
const CONFLICT = 409;
const BASE_URL = 'http://localhost:3001';

describe('parseApiError', () => {
  test('reads the Nest validation shape (message array)', () => {
    const error = parseApiError(BAD_REQUEST, {
      statusCode: BAD_REQUEST,
      message: ['email must be an email', 'password must be longer than or equal to 1 characters'],
      error: 'Bad Request',
    });
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(BAD_REQUEST);
    expect(error.messages).toEqual(['email must be an email', 'password must be longer than or equal to 1 characters']);
    expect(error.code).toBeNull();
  });

  test('reads business codes and password violations', () => {
    const error = parseApiError(BAD_REQUEST, {
      message: ['Password must be at least 12 characters long.'],
      code: 'password_policy',
      violations: ['too_short', 'not_a_real_violation'],
    });
    expect(error.code).toBe('password_policy');
    expect(error.violations).toEqual(['too_short']);
  });

  test('ignores unknown codes and non-object bodies', () => {
    expect(parseApiError(CONFLICT, { code: 'something_new' }).code).toBeNull();
    expect(parseApiError(CONFLICT, 'plain text').messages).toEqual([]);
  });

  test('network failures carry status 0', () => {
    const error = networkError(new TypeError('Failed to fetch'));
    expect(error.status).toBe(NETWORK_ERROR_STATUS);
    expect(error.isNetworkError).toBe(true);
  });
});

describe('buildApiUrl', () => {
  test('prefixes /api and drops empty query values', () => {
    const url = buildApiUrl('/users', { page: 1, search: '', roleId: undefined, isActive: false }, BASE_URL);
    expect(url).toBe(`${BASE_URL}/api/users?page=1&isActive=false`);
  });
});
