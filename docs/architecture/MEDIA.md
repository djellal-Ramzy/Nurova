# Product media (Cloudinary)

Images and videos are stored on Cloudinary. The browser uploads straight to
Cloudinary with a signature from the API; the API secret never leaves the
server.

## Setup

1. Create a Cloudinary account (free tier is enough to start).
2. Dashboard → API Keys: copy the cloud name, API key and API secret.
3. In the API environment (`.env`, server only):

   ```
   CLOUDINARY_CLOUD_NAME=your-cloud
   CLOUDINARY_API_KEY=123456789012345
   CLOUDINARY_API_SECRET=…            # never in the web app, never committed
   CLOUDINARY_FOLDER=nuvora           # optional; every upload goes under it
   ```

4. Restart the API. Without all three values the media endpoints answer
   `503 media_storage_disabled` and the editor says uploads are not
   configured; everything else works.

Use a different folder per environment (`nuvora/dev`, `nuvora/prod`) when
they share an account.

## How an upload works

```
editor ──POST /api/media/signatures {kind}──► API: signs public_id "<folder>/<uuid>"
   │                                            + allowed formats; records cloudinary_uploads
   ├──POST <cloudinary upload URL> (file + signed params)──► Cloudinary
   └──POST /api/products/:id/media {publicId}──► API checks, then attaches
```

Attaching is refused unless the upload was signed by this API
(`unknown_upload`), sits in the folder (`foreign_folder`), exists on
Cloudinary (`upload_missing`), has an allowed format (`format_not_allowed`)
and size (`too_large`), and was never attached (`already_attached`).

| Kind | Formats | Max size |
| --- | --- | --- |
| image | jpg, jpeg, png, webp, avif | 10 MB |
| video | mp4, webm | 100 MB |

## Delivery

URLs use `f_auto,q_auto` (format and quality picked per browser). The API
returns sized URLs (200, 800, 1600 px) and a poster frame for videos; the
storefront's `next/image` loader asks Cloudinary for the exact width each
screen needs.

## Clean-up

- Deleting a media row destroys the file only when no other media row uses
  it; a failed destroy is retried by maintenance.
- Maintenance destroys uploads never attached after 24 hours.
