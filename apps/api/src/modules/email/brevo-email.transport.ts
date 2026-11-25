import { HttpStatus } from '@nestjs/common';
import {
  EmailDeliveryError,
  EmailTransport,
  type OutgoingEmail,
  type SentEmail,
} from './email-transport.js';

const BREVO_SEND_URL = 'https://api.brevo.com/v3/smtp/email';
const REQUEST_TIMEOUT_MS = 10_000;

// "Name <address>" as written in EMAIL_FROM; the name part is optional.
// Matches "NUVORA <no-reply@nuvora.dz>" and "<no-reply@nuvora.dz>"; rejects "NUVORA" and "NUVORA <>".
// https://regex101.com/?flavor=javascript&regex=%5E%5Cs*(%5B%5E%3C%5D*%3F)%5Cs*%3C(%5B%5E%3C%3E%5Cs%5D%2B%40%5B%5E%3C%3E%5Cs%5D%2B)%3E%5Cs*%24&testString=NUVORA%20%3Cno-reply%40nuvora.dz%3E%0A%3Cno-reply%40nuvora.dz%3E%0ANUVORA%0ANUVORA%20%3C%3E
const NAMED_ADDRESS = /^\s*([^<]*?)\s*<([^<>\s]+@[^<>\s]+)>\s*$/;

export type BrevoConfig = { apiKey: string; from: string };

type Sender = { name?: string; email: string };

const parseSender = (from: string): Sender => {
  const match = NAMED_ADDRESS.exec(from);
  const [, name, email] = match ?? [];
  if (!email) throw new Error('EMAIL_FROM must look like "Name <address@domain>"');
  return name ? { name, email } : { email };
};

/** Rate limits and server errors pass; anything else will fail the same way again. */
const isRetryableStatus = (status: number): boolean =>
  status === HttpStatus.TOO_MANY_REQUESTS || status >= HttpStatus.INTERNAL_SERVER_ERROR;

const messageIdOf = (body: unknown): string | null =>
  typeof body === 'object' && body !== null && 'messageId' in body && typeof body.messageId === 'string'
    ? body.messageId
    : null;

/**
 * Brevo transactional e-mail over its HTTP API (no SDK). Errors carry the
 * HTTP status only: the response body could echo request data, and the API
 * key must never reach a log.
 */
export class BrevoEmailTransport extends EmailTransport {
  readonly name = 'brevo' as const;
  private readonly sender: Sender;

  constructor(
    private readonly config: BrevoConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    super();
    this.sender = parseSender(config.from);
  }

  async send(email: OutgoingEmail): Promise<SentEmail> {
    const response = await this.post(email);
    if (!response.ok) {
      throw new EmailDeliveryError(`Brevo refused the message (HTTP ${response.status})`, isRetryableStatus(response.status));
    }
    const body: unknown = await response.json().catch(() => null);
    return { providerMessageId: messageIdOf(body) };
  }

  private async post(email: OutgoingEmail): Promise<Response> {
    try {
      return await this.fetchImpl(BREVO_SEND_URL, {
        method: 'POST',
        headers: { 'api-key': this.config.apiKey, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          sender: this.sender,
          to: [{ email: email.to }],
          subject: email.subject,
          htmlContent: email.html,
          textContent: email.text,
          tags: email.tags,
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error: unknown) {
      throw new EmailDeliveryError('Brevo could not be reached', true, { cause: error });
    }
  }
}
