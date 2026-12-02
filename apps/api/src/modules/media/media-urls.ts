import type { MediaUrls } from '@nuvora/contracts';
import type { MediaStorage } from './media-storage.js';

const THUMBNAIL_WIDTH = 200;
const MEDIUM_WIDTH = 800;
const LARGE_WIDTH = 1_600;
const CLOUDINARY = 'cloudinary';

type StoredMedia = { kind: string; storage: string; storageKey: string; url: string };

/**
 * Delivery URLs per size. Cloudinary media get optimised, resized URLs; a
 * file stored elsewhere (or while Cloudinary is not configured) is served
 * as stored, at every size.
 */
export const mediaUrlsOf = (storage: MediaStorage, media: StoredMedia): MediaUrls => {
  const isVideo = media.kind === 'video';
  if (!storage.enabled || media.storage !== CLOUDINARY) {
    return { thumbnail: media.url, medium: media.url, large: media.url, original: media.url, poster: null };
  }
  const kind = isVideo ? 'video' : 'image';
  const sized = (width: number): string => (isVideo ? storage.posterUrl(media.storageKey, width) : storage.deliveryUrl(kind, media.storageKey, width));
  return {
    thumbnail: sized(THUMBNAIL_WIDTH),
    medium: sized(MEDIUM_WIDTH),
    large: sized(LARGE_WIDTH),
    original: storage.deliveryUrl(kind, media.storageKey),
    poster: isVideo ? storage.posterUrl(media.storageKey, LARGE_WIDTH) : null,
  };
};
