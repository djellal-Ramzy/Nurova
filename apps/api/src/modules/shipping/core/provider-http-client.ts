import { request as httpsRequest } from 'node:https';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@nuvora/database';
import { PrismaService } from '../../../database/prisma.service.js';
import { redact } from '../../integrations/redact.js';
import { assertPublicHttpsUrl, guardedLookup } from './host-guard.js';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type ProviderHttpRequest = {
  method: HttpMethod;
  url: string;
  headers?: Readonly<Record<string, string>>;
  /** Sent as JSON unless a string. */
  body?: unknown;
  /** For the log: create_parcel, get_status… */
  operation: string;
  timeoutMs?: number;
  /**
   * Retry on 429 / 5xx / network errors. Default: only for GET. A POST that
   * may have reached the provider is never retried here (duplicate risk):
   * the adapter reports `unknown_outcome` instead.
   */
  retry?: boolean;
  /** Provider-specific secret field names to hide in the log (credential schema). */
  secretFields?: readonly string[];
  referenceType?: string;
  referenceId?: string;
};

export type ProviderHttpResponse = { status: number; headers: Readonly<Record<string, string>>; text: string; json: unknown };

/** A response never arrived (timeout, network, refused host, oversized body). HTTP error statuses are responses, not this. */
export class ProviderHttpError extends Error {
  constructor(
    readonly kind: 'timeout' | 'network' | 'blocked_host' | 'too_large',
    message: string,
  ) {
    super(message);
    this.name = 'ProviderHttpError';
  }
}

export type TransportRequest = { method: HttpMethod; url: URL; headers: Record<string, string>; body: string | undefined; timeoutMs: number; maxBytes: number };
export type TransportResponse = { status: number; headers: Record<string, string>; text: string };
/** Performs one HTTP exchange; replaced by a fake in tests. */
export type HttpTransport = (request: TransportRequest) => Promise<TransportResponse>;

const DEFAULT_TIMEOUT_MS = 10_000;
const BYTES_PER_MEGABYTE = 1_048_576;
const MAX_RESPONSE_MEGABYTES = 5;
const MAX_RESPONSE_BYTES = MAX_RESPONSE_MEGABYTES * BYTES_PER_MEGABYTE;
const BACKOFF_FACTOR = 2;
const MAX_RETRIES = 2;
const BASE_RETRY_DELAY_MS = 500;
const MAX_RETRY_DELAY_MS = 30_000;
const MS_PER_SECOND = 1_000;
const MS_PER_MINUTE = 60_000;
const MAX_LOGGED_CHARS = 20_000;
const MAX_ERROR_CHARS = 500;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_SERVER_ERROR = 500;
const HTTP_OK_MIN = 200;
const HTTP_OK_MAX = 299;

const flattenHeaders = (headers: Record<string, string | string[] | undefined>): Record<string, string> =>
  Object.fromEntries(Object.entries(headers).flatMap(([key, value]) => (value === undefined ? [] : [[key.toLowerCase(), Array.isArray(value) ? value.join(', ') : value]])));

/** The real transport: HTTPS only, every resolved address checked at connect time, timeout and size cap. */
export const httpsTransport: HttpTransport = (request) =>
  new Promise((resolve, reject) => {
    const outgoing = httpsRequest(
      request.url,
      { method: request.method, headers: request.headers, lookup: guardedLookup(), timeout: request.timeoutMs },
      (incoming) => {
        const chunks: Buffer[] = [];
        let size = 0;
        incoming.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > request.maxBytes) {
            outgoing.destroy(new ProviderHttpError('too_large', 'The provider response is too large'));
            return;
          }
          chunks.push(chunk);
        });
        incoming.on('end', () => resolve({ status: incoming.statusCode ?? 0, headers: flattenHeaders(incoming.headers), text: Buffer.concat(chunks).toString('utf8') }));
        incoming.on('error', reject);
      },
    );
    outgoing.on('timeout', () => outgoing.destroy(new ProviderHttpError('timeout', 'The provider did not answer in time')));
    outgoing.on('error', (error: Error & { code?: string }) => {
      if (error instanceof ProviderHttpError) return reject(error);
      reject(new ProviderHttpError(error.code === 'EBLOCKEDHOST' ? 'blocked_host' : 'network', error.message));
    });
    if (request.body !== undefined) outgoing.write(request.body);
    outgoing.end();
  });

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

const isRetryableStatus = (status: number): boolean => status === HTTP_TOO_MANY_REQUESTS || status >= HTTP_SERVER_ERROR;
const isSuccess = (status: number): boolean => status >= HTTP_OK_MIN && status <= HTTP_OK_MAX;

const retryDelayMs = (attempt: number, retryAfter: string | undefined): number => {
  const seconds = retryAfter ? Number(retryAfter) : Number.NaN;
  const wanted = Number.isFinite(seconds) ? seconds * MS_PER_SECOND : BASE_RETRY_DELAY_MS * BACKOFF_FACTOR ** attempt;
  return Math.min(wanted, MAX_RETRY_DELAY_MS);
};

const truncateForLog = (value: unknown): Prisma.InputJsonValue => {
  const text = JSON.stringify(value) ?? 'null';
  return (text.length > MAX_LOGGED_CHARS ? { truncated: text.slice(0, MAX_LOGGED_CHARS) } : JSON.parse(text)) as Prisma.InputJsonValue;
};

/** The URL as logged: query values under sensitive names (api_key, token…) replaced. */
const loggableUrl = (url: URL, secretFields: readonly string[]): string => {
  const params = Object.fromEntries(url.searchParams.entries());
  const safe = redact(params, secretFields) as Record<string, string>;
  const query = new URLSearchParams(safe).toString();
  return `${url.origin}${url.pathname}${query ? `?${query}` : ''}`;
};

/** In-memory sliding window per connection, from the provider's documented limit. */
class RateLimiter {
  private sent: number[] = [];

  constructor(
    private readonly perMinute: number,
    private readonly sleep: (ms: number) => Promise<void>,
  ) {}

  async acquire(now: () => number): Promise<void> {
    const windowStart = now() - MS_PER_MINUTE;
    this.sent = this.sent.filter((sentAt) => sentAt > windowStart);
    const oldest = this.sent[0];
    if (oldest !== undefined && this.sent.length >= this.perMinute) {
      await this.sleep(oldest + MS_PER_MINUTE - now());
      return this.acquire(now);
    }
    this.sent.push(now());
  }
}

const serializeBody = (body: unknown): string | undefined => {
  if (body === undefined) return undefined;
  return typeof body === 'string' ? body : JSON.stringify(body);
};

export type ClientScope = { provider: string; connectionId: string; requestsPerMinute: number | null };

/**
 * The only way adapters reach a provider. HTTPS to public hosts only; a
 * timeout on every call; retries with back-off for safe requests; the
 * provider's documented rate limit per connection; every call logged in
 * integration_logs with credentials, names, phones and addresses redacted.
 */
export class ProviderHttpClient {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: ClientScope,
    private readonly transport: HttpTransport,
    private readonly limiter: RateLimiter | null,
    private readonly sleep: (ms: number) => Promise<void>,
  ) {}

  async send(request: ProviderHttpRequest): Promise<ProviderHttpResponse> {
    const url = assertPublicHttpsUrl(request.url);
    const headers = { accept: 'application/json', ...(request.body !== undefined && typeof request.body !== 'string' ? { 'content-type': 'application/json' } : {}), ...request.headers };
    const body = serializeBody(request.body);
    const retry = request.retry ?? request.method === 'GET';
    return this.attempt({ request, url, headers, body, retry }, 0);
  }

  private async attempt(call: { request: ProviderHttpRequest; url: URL; headers: Record<string, string>; body: string | undefined; retry: boolean }, attempt: number): Promise<ProviderHttpResponse> {
    await this.limiter?.acquire(Date.now);
    const started = Date.now();
    try {
      const response = await this.transport({ method: call.request.method, url: call.url, headers: call.headers, body: call.body, timeoutMs: call.request.timeoutMs ?? DEFAULT_TIMEOUT_MS, maxBytes: MAX_RESPONSE_BYTES });
      const json = parseJson(response.text);
      await this.log(call, { status: response.status, json, text: response.text, durationMs: Date.now() - started, error: null });
      if (call.retry && isRetryableStatus(response.status) && attempt < MAX_RETRIES) {
        await this.sleep(retryDelayMs(attempt, response.headers['retry-after']));
        return this.attempt(call, attempt + 1);
      }
      return { status: response.status, headers: response.headers, text: response.text, json };
    } catch (error: unknown) {
      const failure = error instanceof ProviderHttpError ? error : new ProviderHttpError('network', error instanceof Error ? error.message : String(error));
      await this.log(call, { status: null, json: null, text: '', durationMs: Date.now() - started, error: failure.message });
      if (call.retry && (failure.kind === 'timeout' || failure.kind === 'network') && attempt < MAX_RETRIES) {
        await this.sleep(retryDelayMs(attempt, undefined));
        return this.attempt(call, attempt + 1);
      }
      throw failure;
    }
  }

  private async log(
    call: { request: ProviderHttpRequest; url: URL; headers: Record<string, string>; body: string | undefined },
    outcome: { status: number | null; json: unknown; text: string; durationMs: number; error: string | null },
  ): Promise<void> {
    const secretFields = call.request.secretFields ?? [];
    const requestBody = call.body === undefined ? null : (parseJson(call.body) ?? '[non-JSON body]');
    await this.prisma.integrationLog.create({
      data: {
        provider: this.scope.provider,
        operation: call.request.operation,
        direction: 'out',
        referenceType: call.request.referenceType ?? 'shipping_connection',
        referenceId: call.request.referenceId ?? this.scope.connectionId,
        request: truncateForLog(redact({ method: call.request.method, url: loggableUrl(call.url, secretFields), headers: call.headers, body: requestBody }, secretFields)),
        response: outcome.status === null ? Prisma.DbNull : truncateForLog(redact(outcome.json ?? { nonJsonLength: outcome.text.length }, secretFields)),
        httpStatus: outcome.status,
        durationMs: outcome.durationMs,
        success: outcome.status !== null && isSuccess(outcome.status),
        error: outcome.error?.slice(0, MAX_ERROR_CHARS) ?? null,
      },
    });
  }
}

const realSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));

/**
 * Builds one client per connection call. Rate limiters live here, so a
 * connection's limit holds across calls (per API instance).
 */
@Injectable()
export class ProviderHttpClientFactory {
  private readonly limiters = new Map<string, RateLimiter>();
  private transport: HttpTransport = httpsTransport;
  private sleep: (ms: number) => Promise<void> = realSleep;

  constructor(private readonly prisma: PrismaService) {}

  forConnection(scope: ClientScope): ProviderHttpClient {
    return new ProviderHttpClient(this.prisma, scope, this.transport, this.limiterFor(scope), this.sleep);
  }

  /** Tests only: a fake network and instant back-off. */
  useTestDoubles(doubles: { transport?: HttpTransport; sleep?: (ms: number) => Promise<void> }): void {
    this.transport = doubles.transport ?? this.transport;
    this.sleep = doubles.sleep ?? this.sleep;
  }

  private limiterFor(scope: ClientScope): RateLimiter | null {
    if (!scope.requestsPerMinute) return null;
    const existing = this.limiters.get(scope.connectionId);
    if (existing) return existing;
    const created = new RateLimiter(scope.requestsPerMinute, (ms) => this.sleep(ms));
    this.limiters.set(scope.connectionId, created);
    return created;
  }
}
