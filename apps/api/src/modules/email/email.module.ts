import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EmailTransportKind, type ValidatedEnvironment } from '../../config/env.config.js';
import { BrevoEmailTransport } from './brevo-email.transport.js';
import { EmailDispatcherService } from './email-dispatcher.service.js';
import { EmailTransport } from './email-transport.js';
import { EmailService } from './email.service.js';
import { LogEmailTransport } from './log-email.transport.js';
import { WebLinksService } from './web-links.service.js';

/** Picks the transport from EMAIL_TRANSPORT; env validation guarantees its settings. */
const transportFrom = (config: ConfigService<ValidatedEnvironment, true>): EmailTransport => {
  if (config.get('EMAIL_TRANSPORT', { infer: true }) !== EmailTransportKind.Brevo) return new LogEmailTransport();
  return new BrevoEmailTransport({
    apiKey: config.get('BREVO_API_KEY', { infer: true }) ?? '',
    from: config.get('EMAIL_FROM', { infer: true }),
  });
};

@Module({
  providers: [
    { provide: EmailTransport, useFactory: transportFrom, inject: [ConfigService] },
    EmailService,
    EmailDispatcherService,
    WebLinksService,
  ],
  exports: [EmailService, WebLinksService],
})
export class EmailModule {}
