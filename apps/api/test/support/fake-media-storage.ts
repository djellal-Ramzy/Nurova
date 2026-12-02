import { MEDIA_LIMITS, MediaStorage, type MediaKind, type SignedUpload, type StoredResource } from '../../src/modules/media/media-storage.js';

const FAKE_FOLDER = 'nuvora-test';
const FAKE_CLOUD = 'fake-cloud';
/** A small valid image, unless a test says otherwise. */
const DEFAULT_BYTES = 1_000;
const DEFAULT_WIDTH = 800;
const DEFAULT_HEIGHT = 600;

/**
 * In-memory stand-in for Cloudinary. A test "uploads" with `upload()`, as
 * the browser would after a signature; `destroyed` lists deleted ids.
 */
export class FakeMediaStorage extends MediaStorage {
  readonly enabled = true;
  readonly folder = FAKE_FOLDER;
  readonly destroyed: string[] = [];
  private readonly resources = new Map<string, StoredResource>();

  signUpload(kind: MediaKind, name: string): SignedUpload {
    return {
      cloudName: FAKE_CLOUD,
      apiKey: 'fake-key',
      resourceType: kind,
      uploadUrl: `https://fake.invalid/${kind}/upload`,
      params: { public_id: `${this.folder}/${name}`, timestamp: 0, allowed_formats: MEDIA_LIMITS[kind].formats.join(',') },
      signature: 'fake-signature',
      maxBytes: MEDIA_LIMITS[kind].maxBytes,
    };
  }

  /** Stores a resource as if it had been uploaded; defaults make a small valid image. */
  upload(publicId: string, overrides: Partial<StoredResource> = {}): StoredResource {
    const resource: StoredResource = {
      publicId,
      kind: 'image',
      format: 'webp',
      bytes: DEFAULT_BYTES,
      width: DEFAULT_WIDTH,
      height: DEFAULT_HEIGHT,
      durationSeconds: null,
      secureUrl: `https://fake.invalid/${publicId}`,
      ...overrides,
    };
    this.resources.set(publicId, resource);
    return resource;
  }

  async lookup(kind: MediaKind, publicId: string): Promise<StoredResource | null> {
    const resource = this.resources.get(publicId);
    return resource?.kind === kind ? resource : null;
  }

  async destroy(_kind: MediaKind, publicId: string): Promise<void> {
    this.resources.delete(publicId);
    this.destroyed.push(publicId);
  }

  deliveryUrl(kind: MediaKind, publicId: string, width?: number): string {
    return `https://fake.invalid/${kind}/${width ?? 'full'}/${publicId}`;
  }

  posterUrl(publicId: string, width?: number): string {
    return `https://fake.invalid/poster/${width ?? 'full'}/${publicId}.jpg`;
  }

  reset(): void {
    this.resources.clear();
    this.destroyed.length = 0;
  }
}
