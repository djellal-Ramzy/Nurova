import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { IdempotencyStorage, type IdempotencyAcquireResult, type IdempotencyStore, type IdempotencyStoredPayload } from '@nestjs/idempotency';
import { PrismaService } from '../../database/prisma.service.js';

/** The table predates the package; its "scope" column only says where keys come from. */
const SCOPE = 'request';
/** acquire() re-reads when the row it lost to disappears meanwhile (released, expired); a few rounds settle it. */
const MAX_ACQUIRE_ROUNDS = 3;

type Row = { owner: string | null; requestHash: string; response: string | null };

/**
 * The row key: SHA-256 of the record key. Record keys can be hundreds of
 * characters (scope, client key, handler), too long for a btree; distinct
 * keys keep distinct hashes.
 */
const rowKey = (key: string): string => createHash('sha256').update(key).digest('hex');

/**
 * `@nestjs/idempotency` records in `idempotency_keys` (migration 0024).
 * Times come from the database clock (UTC, like every timestamp Prisma
 * writes), so several API instances agree on expiry. Every write is one
 * statement: acquire is an INSERT … ON CONFLICT that takes over only an
 * expired row; complete, release and extend are compare-and-sets on the
 * owner's live lock. The payload is kept as one JSON string value (jsonb
 * cannot hold a \u0000 escape, which a response body may contain). Expired rows are deleted by the maintenance purge.
 */
@Injectable()
export class PrismaIdempotencyStore implements IdempotencyStore {
  constructor(
    private readonly prisma: PrismaService,
    storage: IdempotencyStorage,
  ) {
    storage.registerSource(this);
  }

  async acquire(recordKey: string, owner: string, fingerprint: string, lockTtl: number, round = 1): Promise<IdempotencyAcquireResult> {
    const key = rowKey(recordKey);
    const taken = await this.prisma.$queryRaw<{ owner: string }[]>`
      INSERT INTO idempotency_keys (key, scope, request_hash, owner, locked_at, expires_at, created_at)
      VALUES (${key}, ${SCOPE}, ${fingerprint}, ${owner}, timezone('utc', now()),
              timezone('utc', now()) + ${lockTtl}::bigint * interval '1 millisecond', timezone('utc', now()))
      ON CONFLICT (key) DO UPDATE
        SET request_hash = EXCLUDED.request_hash, owner = EXCLUDED.owner, response_code = NULL, response_body = NULL,
            locked_at = EXCLUDED.locked_at, expires_at = EXCLUDED.expires_at, created_at = EXCLUDED.created_at
        WHERE idempotency_keys.expires_at <= timezone('utc', now())
      RETURNING owner`;
    if (taken.length === 1) return { state: 'acquired' };

    const [found] = await this.prisma.$queryRaw<Row[]>`
      SELECT owner, request_hash AS "requestHash", response_body #>> '{}' AS "response"
        FROM idempotency_keys
       WHERE key = ${key} AND expires_at > timezone('utc', now())`;
    if (found) {
      return found.owner === null
        ? { state: 'completed', fingerprint: found.requestHash, response: JSON.parse(found.response ?? 'null') as IdempotencyStoredPayload }
        : { state: 'in-flight', fingerprint: found.requestHash };
    }
    if (round >= MAX_ACQUIRE_ROUNDS) throw new Error('Idempotency key kept changing while being acquired');
    return this.acquire(recordKey, owner, fingerprint, lockTtl, round + 1);
  }

  async complete(key: string, owner: string, response: IdempotencyStoredPayload, ttl: number): Promise<boolean> {
    const status = 'status' in response ? response.status : null;
    const updated = await this.prisma.$executeRaw`
      UPDATE idempotency_keys
         SET owner = NULL, locked_at = NULL, response_code = ${status}, response_body = to_jsonb(${JSON.stringify(response)}::text),
             expires_at = timezone('utc', now()) + ${ttl}::bigint * interval '1 millisecond'
       WHERE key = ${rowKey(key)} AND owner = ${owner} AND expires_at > timezone('utc', now())`;
    return updated === 1;
  }

  async release(key: string, owner: string): Promise<boolean> {
    const deleted = await this.prisma.$executeRaw`
      DELETE FROM idempotency_keys WHERE key = ${rowKey(key)} AND owner = ${owner} AND expires_at > timezone('utc', now())`;
    return deleted === 1;
  }

  async extend(key: string, owner: string, lockTtl: number): Promise<boolean> {
    const updated = await this.prisma.$executeRaw`
      UPDATE idempotency_keys SET expires_at = timezone('utc', now()) + ${lockTtl}::bigint * interval '1 millisecond'
       WHERE key = ${rowKey(key)} AND owner = ${owner} AND expires_at > timezone('utc', now())`;
    return updated === 1;
  }
}
