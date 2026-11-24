import { BadRequestException, Injectable } from '@nestjs/common';
import {
  describePasswordViolation,
  validatePassword,
  type PasswordContext,
} from '@nuvora/validation';
import { AuthSettings } from './auth-settings.js';

@Injectable()
export class PasswordPolicyService {
  constructor(private readonly settings: AuthSettings) {}

  /** Throws 400 with every violated rule, so the UI can show them all at once. */
  assertAcceptable(password: string, context: PasswordContext): void {
    const policy = this.settings.passwordPolicy;
    const violations = validatePassword(password, policy, context);
    if (!violations.length) return;
    throw new BadRequestException({
      message: violations.map((violation) =>
        describePasswordViolation(violation, policy),
      ),
      error: 'Bad Request',
      code: 'password_policy',
      violations,
    });
  }
}
