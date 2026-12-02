import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { MediaStorage, type MediaKind } from './media-storage.js';

const MS_PER_HOUR = 3_600_000;
/** A signed upload never attached within this many hours is abandoned. */
const ORPHAN_AFTER_HOURS = 24;
const BATCH_SIZE = 100;

const toKind = (value: string): MediaKind => (value === 'video' ? 'video' : 'image');

/**
 * Removes files from the storage provider once nothing uses them: uploads
 * signed but never attached (after 24 h), and files whose last media row
 * was deleted. A file still referenced by a media row is never destroyed.
 */
@Injectable()
export class MediaCleanupService {
  private readonly logger = new Logger(MediaCleanupService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: MediaStorage,
  ) {}

  /** Destroys abandoned uploads; returns how many were removed. Failures are retried next round. */
  async purgeOrphans(now: Date): Promise<number> {
    if (!this.storage.enabled) return 0;
    const cutoff = new Date(now.getTime() - ORPHAN_AFTER_HOURS * MS_PER_HOUR);
    const orphans = await this.prisma.cloudinaryUpload.findMany({
      where: { attachedAt: null, createdAt: { lt: cutoff } },
      orderBy: { createdAt: 'asc' },
      take: BATCH_SIZE,
    });
    const outcomes = await orphans.reduce<Promise<boolean[]>>(async (previous, upload) => {
      const done = await previous;
      return [...done, await this.release(upload.publicId, toKind(upload.kind))];
    }, Promise.resolve([]));
    return outcomes.filter(Boolean).length;
  }

  /**
   * Destroys the file unless a media row still references it, then forgets
   * the upload. Returns false when the file is still in use or the provider
   * failed (the upload row stays, so a later round retries).
   */
  async release(publicId: string, kind: MediaKind): Promise<boolean> {
    const stillUsed = await this.prisma.productMedia.count({ where: { storage: 'cloudinary', storageKey: publicId } });
    if (stillUsed > 0) {
      await this.prisma.cloudinaryUpload.updateMany({ where: { publicId, attachedAt: null }, data: { attachedAt: new Date() } });
      return false;
    }
    try {
      await this.storage.destroy(kind, publicId);
    } catch (error: unknown) {
      this.logger.warn(`Could not destroy ${publicId}: ${error instanceof Error ? error.message : 'unknown error'}`);
      return false;
    }
    await this.prisma.cloudinaryUpload.deleteMany({ where: { publicId } });
    return true;
  }
}
