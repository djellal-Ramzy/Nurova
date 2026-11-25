/** One message, already rendered. The transport only delivers it. */
export type OutgoingEmail = {
  to: string;
  subject: string;
  html: string;
  text: string;
  tags: readonly string[];
};

export type SentEmail = { providerMessageId: string | null };

export type EmailTransportName = 'log' | 'brevo' | 'memory';

/**
 * Port between the e-mail service and a provider. Swapping providers means
 * one more implementation of this class and a configuration change; nothing
 * that decides *what* to send ever imports a provider.
 */
export abstract class EmailTransport {
  abstract readonly name: EmailTransportName;
  abstract send(email: OutgoingEmail): Promise<SentEmail>;
}

/**
 * A delivery that did not happen. `retryable` tells the dispatcher whether
 * trying again later can help (rate limit, outage) or not (bad request).
 */
export class EmailDeliveryError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'EmailDeliveryError';
  }
}
