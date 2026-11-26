import { ServiceUnavailableException } from '@nestjs/common';

export type MediaKind = 'image' | 'video';

const BYTES_PER_KILOBYTE = 1_024;
const MEGABYTE = BYTES_PER_KILOBYTE * BYTES_PER_KILOBYTE;
const MAX_IMAGE_MEGABYTES = 10;
const MAX_VIDEO_MEGABYTES = 100;

/** What may be uploaded, per kind (spec: images ≤ 10 MB, videos ≤ 100 MB). */
export const MEDIA_LIMITS: Readonly<Record<MediaKind, { formats: readonly string[]; maxBytes: number }>> = {
  image: { formats: ['jpg', 'jpeg', 'png', 'webp', 'avif'], maxBytes: MAX_IMAGE_MEGABYTES * MEGABYTE },
  video: { formats: ['mp4', 'webm'], maxBytes: MAX_VIDEO_MEGABYTES * MEGABYTE },
};

/** Parameters the browser sends with its direct upload; the secret never leaves the server. */
export type SignedUpload = {
  cloudName: string;
  apiKey: string;
  resourceType: MediaKind;
  uploadUrl: string;
  /** Every signed parameter, sent as is with the file. */
  params: Record<string, string | number>;
  signature: string;
  maxBytes: number;
};

export type StoredResource = {
  publicId: string;
  kind: MediaKind;
  format: string;
  bytes: number;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  secureUrl: string;
};

/** The storage provider failed or could not be reached; never carries credentials. */
export class MediaStorageError extends Error {}

/**
 * Where product images and videos live. The API signs uploads the browser
 * makes directly, then verifies what was uploaded before attaching it.
 */
export abstract class MediaStorage {
  abstract readonly enabled: boolean;
  /** Every public id we sign starts with this folder. */
  abstract readonly folder: string;
  abstract signUpload(kind: MediaKind, name: string): SignedUpload;
  /** The uploaded resource, or null when the provider does not know it. */
  abstract lookup(kind: MediaKind, publicId: string): Promise<StoredResource | null>;
  abstract destroy(kind: MediaKind, publicId: string): Promise<void>;
  abstract deliveryUrl(kind: MediaKind, publicId: string, width?: number): string;
  abstract posterUrl(publicId: string, width?: number): string;
}

const unavailable = (): ServiceUnavailableException =>
  new ServiceUnavailableException({ message: 'Media storage is not configured', code: 'media_storage_disabled' });

/** Used when the Cloudinary settings are missing: media endpoints answer 503. */
export class DisabledMediaStorage extends MediaStorage {
  readonly enabled = false;
  readonly folder = '';

  signUpload(): SignedUpload {
    throw unavailable();
  }

  async lookup(): Promise<StoredResource | null> {
    throw unavailable();
  }

  async destroy(): Promise<void> {
    throw unavailable();
  }

  deliveryUrl(): string {
    throw unavailable();
  }

  posterUrl(): string {
    throw unavailable();
  }
}
