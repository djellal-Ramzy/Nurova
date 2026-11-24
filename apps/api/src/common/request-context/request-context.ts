import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

/** Per-request facts that deep layers (the audit log) need without threading them through every call. */
export type RequestContext = {
  requestId: string;
  userAgent: string | null;
};

export const REQUEST_ID_HEADER = 'x-request-id';

/** User agents are attacker-controlled: cap what is stored. */
const MAX_USER_AGENT_LENGTH = 512;

// An incoming request id we accept as-is: 1–64 of letters, digits, ".", "_", "-".
// Matches "req-7f3a9c.01" and a UUID; rejects 'x"; DROP TABLE audit_logs; --' and anything longer than 64.
// https://regex101.com/?flavor=javascript&regex=%5E%5BA-Za-z0-9._-%5D%7B1%2C64%7D%24&flags=gm&testString=req-7f3a9c.01%0A0190f1c2-7a3b-7c4d-8e5f-0123456789ab%0Ax%22%3B%20DROP%20TABLE%20audit_logs%3B%20--
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{1,64}$/;

const storage = new AsyncLocalStorage<RequestContext>();

/** Undefined outside an HTTP request (bootstrap, scheduled jobs). */
export const currentRequestContext = (): RequestContext | undefined => storage.getStore();

/**
 * Express middleware, installed first. Keeps a well-formed incoming
 * X-Request-Id (set by a proxy or the frontend) so logs correlate across
 * hops; otherwise generates one. Echoed on the response either way.
 */
export const requestContextMiddleware = (request: Request, response: Response, next: NextFunction): void => {
  const incoming = request.get(REQUEST_ID_HEADER);
  const requestId = incoming && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
  const userAgent = request.get('user-agent')?.slice(0, MAX_USER_AGENT_LENGTH) ?? null;
  response.setHeader(REQUEST_ID_HEADER, requestId);
  storage.run({ requestId, userAgent }, next);
};
