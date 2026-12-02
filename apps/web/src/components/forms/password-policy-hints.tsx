'use client';

import {
  DEFAULT_PASSWORD_POLICY,
  validatePassword,
  type PasswordContext,
  type PasswordViolation,
} from '@nuvora/validation';
import { CheckIcon, XIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { fill } from '@/i18n/format';
import { useI18n } from '@/i18n/i18n-provider';
import { cn } from '@/lib/utils';

/** Rules listed to the user, in the order they are usually met while typing. */
const LISTED_RULES: readonly PasswordViolation[] = [
  'too_short',
  'not_enough_character_classes',
  'contains_personal_info',
  'too_common',
];

type PasswordPolicyHintsProps = {
  password: string;
  context?: PasswordContext;
  /** Violations returned by the API (authoritative; its policy can be configured per deployment). */
  serverViolations?: readonly PasswordViolation[];
};

/**
 * Live checklist using the same rules package as the API. It is guidance:
 * the API validates again and its answer is what counts.
 */
export const PasswordPolicyHints = ({ password, context = {}, serverViolations = [] }: PasswordPolicyHintsProps): ReactNode => {
  const { t } = useI18n();
  const policy = DEFAULT_PASSWORD_POLICY;
  const violations = new Set([...validatePassword(password, policy, context), ...serverViolations]);
  const values = { min: policy.minLength, max: policy.maxLength, classes: policy.minCharacterClasses };

  return (
    <ul className="flex flex-col gap-1 text-xs" aria-live="polite">
      {LISTED_RULES.map((rule) => {
        const met = Boolean(password) && !violations.has(rule);
        const Icon = met ? CheckIcon : XIcon;
        return (
          <li key={rule} className={cn('flex items-center gap-1.5', met ? 'text-success' : 'text-muted-foreground')}>
            <Icon aria-hidden className="size-3.5 shrink-0" />
            {fill(t.validation.password[rule], values)}
          </li>
        );
      })}
    </ul>
  );
};
