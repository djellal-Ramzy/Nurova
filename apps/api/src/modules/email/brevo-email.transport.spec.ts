import { HttpStatus } from '@nestjs/common';
import { BrevoEmailTransport } from './brevo-email.transport.js';
import { EmailDeliveryError, type OutgoingEmail } from './email-transport.js';

const API_KEY = 'xkeysib-test-secret-key';
const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';
const MESSAGE_ID = '<abc@smtp-relay.mailin.fr>';

const email: OutgoingEmail = {
  to: 'customer@example.test',
  subject: 'Confirm your e-mail',
  html: '<p>Hi</p>',
  text: 'Hi',
  tags: ['verify_email'],
};

type FetchCall = { url: string; init: RequestInit };

const fetchReturning = (status: number, body: unknown) => {
  const calls: FetchCall[] = [];
  const fetchImpl = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  };
  return { calls, fetchImpl };
};

const transportWith = (fetchImpl: typeof fetch) =>
  new BrevoEmailTransport({ apiKey: API_KEY, from: 'NUVORA <no-reply@example.test>' }, fetchImpl);

const failureOf = async (promise: Promise<unknown>): Promise<EmailDeliveryError> => {
  const error: unknown = await promise.catch((caught: unknown) => caught);
  if (!(error instanceof EmailDeliveryError)) throw new Error('expected an EmailDeliveryError');
  return error;
};

describe('BrevoEmailTransport', () => {
  it('posts to the Brevo API with the api-key header and the sender parsed from EMAIL_FROM', async () => {
    const { calls, fetchImpl } = fetchReturning(HttpStatus.CREATED, { messageId: MESSAGE_ID });
    await transportWith(fetchImpl).send(email);

    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call?.url).toBe(BREVO_URL);
    expect(call?.init.method).toBe('POST');
    expect(new Headers(call?.init.headers).get('api-key')).toBe(API_KEY);
    expect(JSON.parse(String(call?.init.body))).toEqual({
      sender: { name: 'NUVORA', email: 'no-reply@example.test' },
      to: [{ email: email.to }],
      subject: email.subject,
      htmlContent: email.html,
      textContent: email.text,
      tags: email.tags,
    });
  });

  it("returns Brevo's message id", async () => {
    const { fetchImpl } = fetchReturning(HttpStatus.CREATED, { messageId: MESSAGE_ID });
    await expect(transportWith(fetchImpl).send(email)).resolves.toEqual({ providerMessageId: MESSAGE_ID });
  });

  it.each([HttpStatus.TOO_MANY_REQUESTS, HttpStatus.INTERNAL_SERVER_ERROR, HttpStatus.SERVICE_UNAVAILABLE])(
    'treats HTTP %i as retryable',
    async (status) => {
      const { fetchImpl } = fetchReturning(status, { message: 'busy' });
      expect((await failureOf(transportWith(fetchImpl).send(email))).retryable).toBe(true);
    },
  );

  it.each([HttpStatus.BAD_REQUEST, HttpStatus.UNAUTHORIZED])('treats HTTP %i as final', async (status) => {
    const { fetchImpl } = fetchReturning(status, { message: 'invalid' });
    expect((await failureOf(transportWith(fetchImpl).send(email))).retryable).toBe(false);
  });

  it('treats a network failure as retryable', async () => {
    const offline = async (): Promise<Response> => Promise.reject(new TypeError('fetch failed'));
    expect((await failureOf(transportWith(offline).send(email))).retryable).toBe(true);
  });

  it('never puts the api key in an error message', async () => {
    const { fetchImpl } = fetchReturning(HttpStatus.UNAUTHORIZED, { message: `bad key ${API_KEY}` });
    const error = await failureOf(transportWith(fetchImpl).send(email));
    expect(error.message).not.toContain(API_KEY);
  });

  it('refuses an EMAIL_FROM without an address', () => {
    expect(() => new BrevoEmailTransport({ apiKey: API_KEY, from: 'NUVORA' })).toThrow('EMAIL_FROM');
  });
});
