import { Global, Module } from '@nestjs/common';
import { AuthSettings } from './auth-settings.js';
import { PasswordHasherService } from './password-hasher.service.js';
import { PasswordPolicyService } from './password-policy.service.js';
import { RefreshTokenCodec } from './refresh-token.codec.js';

@Global()
@Module({
  providers: [
    AuthSettings,
    PasswordHasherService,
    PasswordPolicyService,
    RefreshTokenCodec,
  ],
  exports: [
    AuthSettings,
    PasswordHasherService,
    PasswordPolicyService,
    RefreshTokenCodec,
  ],
})
export class SecurityModule {}
