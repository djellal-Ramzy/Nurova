import { EmailDeliveryError, EmailTransport, type OutgoingEmail, type SentEmail } from '../../src/modules/email/email-transport.js';

// First link of a plain-text body. Matches "http://localhost:3000/ar/account/verify?token=abc"; rejects "no link here".
// https://regex101.com/?flavor=javascript&regex=https%3F%3A%5C%2F%5C%2F%5B%5E%5Cs%5D%2B&testString=http%3A%2F%2Flocalhost%3A3000%2Far%2Faccount%2Fverify%3Ftoken%3Dabc%0Ano%20link%20here
const LINK = /https?:\/\/[^\s]+/;

/** Test double: keeps every delivered e-mail in memory and can simulate provider failures. */
export class MemoryEmailTransport extends EmailTransport {
  readonly name = 'memory' as const;
  readonly sent: OutgoingEmail[] = [];
  private failures: Array<{ retryable: boolean }> = [];

  failNext(count: number, retryable: boolean): void {
    this.failures = Array.from({ length: count }, () => ({ retryable }));
  }

  reset(): void {
    this.sent.length = 0;
    this.failures = [];
  }

  to(address: string): OutgoingEmail[] {
    return this.sent.filter((email) => email.to === address);
  }

  linkIn(email: OutgoingEmail | undefined): string {
    const link = email?.text.match(LINK)?.[0];
    if (!link) throw new Error('no link in this e-mail');
    return link;
  }

  async send(email: OutgoingEmail): Promise<SentEmail> {
    const failure = this.failures.shift();
    if (failure) throw new EmailDeliveryError('simulated provider failure', failure.retryable);
    this.sent.push(email);
    return { providerMessageId: `memory-${this.sent.length}` };
  }
}
