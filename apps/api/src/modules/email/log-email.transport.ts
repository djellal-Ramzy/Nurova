import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { EmailTransport, type OutgoingEmail, type SentEmail } from './email-transport.js';

// Links in a plain-text body. Matches "https://shop.test/ar/account/verify?token=abc" and "http://localhost:3000/x";
// rejects "ftp://host" and "see the shop".
// https://regex101.com/?flavor=javascript&flags=g&regex=https%3F%3A%5C%2F%5C%2F%5B%5E%5Cs%3C%3E%22%5D%2B&testString=https%3A%2F%2Fshop.test%2Far%2Faccount%2Fverify%3Ftoken%3Dabc%0Ahttp%3A%2F%2Flocalhost%3A3000%2Fx%0Aftp%3A%2F%2Fhost%0Asee%20the%20shop
const LINK = /https?:\/\/[^\s<>"]+/g;

/**
 * Development transport: nothing leaves the machine. Logs recipient, subject
 * and the links of the message, so a developer can follow a verification or
 * reset link. Production refuses this transport (env validation), which is
 * what makes logging those links acceptable here.
 */
export class LogEmailTransport extends EmailTransport {
  readonly name = 'log' as const;
  private readonly logger = new Logger('Email');

  async send(email: OutgoingEmail): Promise<SentEmail> {
    const id = `log-${randomUUID()}`;
    const links = email.text.match(LINK) ?? [];
    this.logger.log(
      `[not sent] to=${email.to} subject="${email.subject}" tags=${email.tags.join(',')} links=${links.join(' ')} id=${id}`,
    );
    return { providerMessageId: id };
  }
}
