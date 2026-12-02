import 'reflect-metadata';
import { resolve } from 'node:path';
import { Logger, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { validateEnvironment } from '../config/env.config.js';
import { PrismaModule } from '../database/prisma.module.js';
import { IntegrationCredentialService } from '../modules/integrations/integration-credential.service.js';
import { IntegrationsModule } from '../modules/integrations/integrations.module.js';

/** Only what re-encryption needs: no HTTP server, no background jobs. */
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', resolve(import.meta.dirname, '../../../../.env')],
      validate: validateEnvironment,
    }),
    PrismaModule,
    IntegrationsModule,
  ],
})
class ReencryptModule {}

/**
 * After adding a key version and making it active
 * (INTEGRATIONS_ENCRYPTION_ACTIVE_KEY), moves every stored credential onto
 * it. Safe to run twice. Remove the old key from INTEGRATIONS_ENCRYPTION_KEYS
 * only once this reports nothing left to re-encrypt.
 *
 *   pnpm --filter @nuvora/api build && pnpm --filter @nuvora/api credentials:reencrypt
 */
const main = async (): Promise<void> => {
  const logger = new Logger('ReencryptCredentials');
  const app = await NestFactory.createApplicationContext(ReencryptModule, { logger: ['error', 'warn', 'log'] });
  try {
    const result = await app.get(IntegrationCredentialService).reencryptAll();
    logger.log(`Re-encrypted ${result.reencrypted} credential(s); ${result.unchanged} already on the active key.`);
  } finally {
    await app.close();
  }
};

main().catch((error: unknown) => {
  // The message only: errors from this path never carry secret values.
  new Logger('ReencryptCredentials').error(error instanceof Error ? error.message : 'Re-encryption failed');
  process.exitCode = 1;
});
