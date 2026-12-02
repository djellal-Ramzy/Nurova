import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ValidatedEnvironment } from '../../config/env.config.js';
import { CloudinaryMediaStorage } from './cloudinary-media-storage.js';
import { MediaCleanupService } from './media-cleanup.service.js';
import { DisabledMediaStorage, MediaStorage } from './media-storage.js';

/** Cloudinary when all three settings are present; otherwise media endpoints answer 503. */
const storageFrom = (config: ConfigService<ValidatedEnvironment, true>): MediaStorage => {
  const cloudName = config.get('CLOUDINARY_CLOUD_NAME', { infer: true });
  const apiKey = config.get('CLOUDINARY_API_KEY', { infer: true });
  const apiSecret = config.get('CLOUDINARY_API_SECRET', { infer: true });
  if (!cloudName || !apiKey || !apiSecret) {
    new Logger('MediaModule').warn('Cloudinary is not configured: product media uploads are disabled.');
    return new DisabledMediaStorage();
  }
  return new CloudinaryMediaStorage({ cloudName, apiKey, apiSecret, folder: config.get('CLOUDINARY_FOLDER', { infer: true }) });
};

@Module({
  providers: [{ provide: MediaStorage, useFactory: storageFrom, inject: [ConfigService] }, MediaCleanupService],
  exports: [MediaStorage, MediaCleanupService],
})
export class MediaModule {}
