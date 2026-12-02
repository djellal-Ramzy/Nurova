-- Media stored on Cloudinary: provider-reported format and video length,
-- and the list of uploads the API signed (only those can be attached;
-- never-attached ones are deleted from Cloudinary after 24 hours).
ALTER TABLE "product_media" ADD COLUMN "format" TEXT,
ADD COLUMN "duration_seconds" DECIMAL(8,2);

CREATE TABLE "cloudinary_uploads" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v7(),
    "public_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "requested_by" UUID,
    "attached_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "cloudinary_uploads_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "cloudinary_uploads_kind_check" CHECK (kind IN ('image', 'video'))
);
CREATE UNIQUE INDEX "cloudinary_uploads_public_id_key" ON "cloudinary_uploads"("public_id");
CREATE INDEX "cloudinary_uploads_attached_at_created_at_idx" ON "cloudinary_uploads"("attached_at", "created_at");
