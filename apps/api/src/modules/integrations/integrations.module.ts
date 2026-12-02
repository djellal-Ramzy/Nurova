import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ValidatedEnvironment } from '../../config/env.config.js';
import { IntegrationCredentialService } from './integration-credential.service.js';
import { parseKeyring, SecretBox } from './secret-box.js';

/**
 * Encrypted storage of integration credentials. Global: shipping (and later
 * notification) providers read credentials through it.
 */
@Global()
@Module({
  providers: [
    {
      provide: SecretBox,
      inject: [ConfigService],
      // Validated at boot (env.config): a malformed keyring never gets here.
      useFactory: (config: ConfigService<ValidatedEnvironment, true>): SecretBox =>
        new SecretBox(
          parseKeyring(config.get('INTEGRATIONS_ENCRYPTION_KEYS', { infer: true }), config.get('INTEGRATIONS_ENCRYPTION_ACTIVE_KEY', { infer: true })),
        ),
    },
    IntegrationCredentialService,
  ],
  exports: [SecretBox, IntegrationCredentialService],
})
export class IntegrationsModule {}
