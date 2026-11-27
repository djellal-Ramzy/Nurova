import { HttpStatus } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { MEDIA_LIMITS, MediaStorage, MediaStorageError, type MediaKind, type SignedUpload, type StoredResource } from './media-storage.js';

const API_BASE = 'https://api.cloudinary.com/v1_1';
const DELIVERY_BASE = 'https://res.cloudinary.com';
const REQUEST_TIMEOUT_MS = 15_000;
const MS_PER_SECOND = 1_000;
const OPTIMISED = 'f_auto,q_auto';
const POSTER_OFFSET = 'so_0';

export type CloudinaryConfig = { cloudName: string; apiKey: string; apiSecret: string; folder: string };

type SignableParams = Readonly<Record<string, string | number>>;

/**
 * Cloudinary request signature: parameters sorted by name, joined as
 * "name=value&…", the API secret appended, SHA-1 in hex.
 * https://cloudinary.com/documentation/authentication_signatures
 */
export const signParams = (params: SignableParams, secret: string): string => {
  const serialised = Object.keys(params)
    .toSorted()
    .map((key) => `${key}=${params[key]}`)
    .join('&');
  return createHash('sha1').update(`${serialised}${secret}`).digest('hex');
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const numberOr = (value: unknown, fallback: number | null): number | null => (typeof value === 'number' ? value : fallback);

const toResource = (kind: MediaKind, body: unknown): StoredResource => {
  if (!isRecord(body) || typeof body.public_id !== 'string' || typeof body.format !== 'string' || typeof body.secure_url !== 'string') {
    throw new MediaStorageError('Cloudinary answered with an unexpected resource shape');
  }
  return {
    publicId: body.public_id,
    kind,
    format: body.format,
    bytes: numberOr(body.bytes, 0) ?? 0,
    width: numberOr(body.width, null),
    height: numberOr(body.height, null),
    durationSeconds: numberOr(body.duration, null),
    secureUrl: body.secure_url,
  };
};

const transformation = (width: number | undefined): string => (width === undefined ? OPTIMISED : `${OPTIMISED},w_${width},c_limit`);

/**
 * Cloudinary over its HTTP APIs (no SDK). Errors name the operation and the
 * HTTP status only: response bodies and network errors can echo request
 * data, and the API secret must never reach a log.
 */
export class CloudinaryMediaStorage extends MediaStorage {
  readonly enabled = true;
  readonly folder: string;

  constructor(
    private readonly config: CloudinaryConfig,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {
    super();
    this.folder = config.folder;
  }

  signUpload(kind: MediaKind, name: string): SignedUpload {
    const limits = MEDIA_LIMITS[kind];
    const params = { public_id: `${this.folder}/${name}`, timestamp: this.timestamp(), allowed_formats: limits.formats.join(',') };
    return {
      cloudName: this.config.cloudName,
      apiKey: this.config.apiKey,
      resourceType: kind,
      uploadUrl: `${API_BASE}/${this.config.cloudName}/${kind}/upload`,
      params,
      signature: signParams(params, this.config.apiSecret),
      maxBytes: limits.maxBytes,
    };
  }

  /** The public id's folders stay path segments ("nuvora/abc"), each part encoded on its own. */
  async lookup(kind: MediaKind, publicId: string): Promise<StoredResource | null> {
    const url = `${API_BASE}/${this.config.cloudName}/resources/${kind}/upload/${publicId.split('/').map(encodeURIComponent).join('/')}`;
    const credentials = Buffer.from(`${this.config.apiKey}:${this.config.apiSecret}`).toString('base64');
    const response = await this.request('lookup', url, { method: 'GET', headers: { authorization: `Basic ${credentials}` } });
    if (response.status === HttpStatus.NOT_FOUND) return null;
    if (!response.ok) throw new MediaStorageError(`Cloudinary lookup failed (HTTP ${response.status})`);
    return toResource(kind, await response.json().catch(() => null));
  }

  async destroy(kind: MediaKind, publicId: string): Promise<void> {
    const params = { public_id: publicId, timestamp: this.timestamp() };
    const body = new URLSearchParams({
      public_id: publicId,
      timestamp: String(params.timestamp),
      api_key: this.config.apiKey,
      signature: signParams(params, this.config.apiSecret),
    });
    const response = await this.request('destroy', `${API_BASE}/${this.config.cloudName}/${kind}/destroy`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!response.ok) throw new MediaStorageError(`Cloudinary destroy failed (HTTP ${response.status})`);
  }

  deliveryUrl(kind: MediaKind, publicId: string, width?: number): string {
    return `${DELIVERY_BASE}/${this.config.cloudName}/${kind}/upload/${transformation(width)}/${publicId}`;
  }

  /** A still image of the video's first frame. */
  posterUrl(publicId: string, width?: number): string {
    return `${DELIVERY_BASE}/${this.config.cloudName}/video/upload/${POSTER_OFFSET},${transformation(width)}/${publicId}.jpg`;
  }

  private timestamp(): number {
    return Math.floor(this.now() / MS_PER_SECOND);
  }

  private async request(operation: string, url: string, init: RequestInit): Promise<Response> {
    try {
      return await this.fetchImpl(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    } catch {
      // The original error is dropped on purpose: it may quote the request.
      throw new MediaStorageError(`Cloudinary could not be reached (${operation})`);
    }
  }
}
