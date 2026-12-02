'use client';

import { EyeIcon, EyeOffIcon } from 'lucide-react';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group';
import { useI18n } from '@/i18n/i18n-provider';

type PasswordInputProps = Omit<ComponentProps<typeof InputGroupInput>, 'type'>;

/** Password field with a show/hide toggle. Passwords are always typed left-to-right. */
export const PasswordInput = (props: PasswordInputProps): ReactNode => {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  const label = visible ? t.auth.hidePassword : t.auth.showPassword;

  return (
    <InputGroup className="h-10">
      <InputGroupInput {...props} type={visible ? 'text' : 'password'} dir="ltr" spellCheck={false} />
      <InputGroupAddon align="inline-end">
        <InputGroupButton
          size="icon-xs"
          aria-label={label}
          aria-pressed={visible}
          onClick={() => setVisible((current) => !current)}
        >
          {visible ? <EyeOffIcon /> : <EyeIcon />}
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  );
};
