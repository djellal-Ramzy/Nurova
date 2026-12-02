import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ValidatedEnvironment } from '../../config/env.config.js';
import { AuthSettings } from './auth-settings.js';
import { PasswordHasherService } from './password-hasher.service.js';
import { PasswordPolicyService } from './password-policy.service.js';
import { PrivacyHasher } from './privacy-hasher.js';
import { RefreshTokenCodec } from './refresh-token.codec.js';

@Global()
@Module({
  providers: [
    AuthSettings,
    PasswordHasherService,
    PasswordPolicyService,
    RefreshTokenCodec,
    {
      provide: PrivacyHasher,
      inject: [ConfigService],
      useFactory: (config: ConfigService<ValidatedEnvironment, true>): PrivacyHasher =>
        new PrivacyHasher(config.get('PRIVACY_HASH_KEY', { infer: true }) || undefined),
    },
  ],
  exports: [
    AuthSettings,
    PasswordHasherService,
    PasswordPolicyService,
    RefreshTokenCodec,
    PrivacyHasher,
  ],
})
export class SecurityModule {}
