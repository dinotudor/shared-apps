# 0012. Dish photos in S3-compatible object storage

- Status: accepted
- Date: 2026-12-05
- Issue: #23

## Context

Members add a photo to a dish (brief 3.1). Photos are files of up to 5 MB, read far more often than written, and the app's only data store so far is PostgreSQL. The playbook's ADR 0007 says another store needs an ADR.

The production infrastructure isn't chosen yet. Wherever the API runs, the photos should live outside its server, so a lost or replaced server doesn't lose them, and they shouldn't make the server's disk or the database grow. Running costs should stay at or near zero.

## Decision

1. **Dish photos go to object storage, through the S3 API.** PostgreSQL keeps only each dish's photo key (`dishes.dish.photo_key`). `packages/storage` wraps the AWS SDK v3 in a small `ObjectStorage` (`put`, `delete`, `signedUrl`), so modules don't depend on the SDK.
2. **The production service is chosen with the production infrastructure.** Any S3-compatible service works, through settings alone: AWS S3, Cloudflare R2, Backblaze B2, Hetzner Object Storage, Google Cloud Storage, or SeaweedFS on our own server. To keep that true, the client uses only plain S3 calls: no CRC checksums, and one object per delete.
3. **Locally and in tests: SeaweedFS** (`weed mini`), in `compose.yaml` and through Testcontainers. MinIO's free images were discontinued in October 2025, and LocalStack needs an account token since 2026.
4. **The bucket is private.** The API hands out presigned GET URLs. Each is signed as of the start of a 6-hour window and lasts 12 hours, so pages rendered in the same window get the same URL and browsers can cache the photo.
5. **Every `S3_*` setting is required.** The API refuses to start without them, so a missing value shows at deploy time, not at the first upload.

The setup steps and settings are in [docs/object-storage.md](../object-storage.md).

## Consequences

- A second store to run: one bucket and one access key to create and rotate, and a third service in `compose.yaml`.
- Changing provider later means copying the bucket's objects and changing the settings. Photo keys stay the same.
- A database backup doesn't include the photos. Restoring an old backup can point dishes at photos that were since deleted; they show as broken images.
- A failed delete leaves unused objects in the bucket. They are logged; a clean-up job is #123.
- Photo URLs expire, so a page left open for more than 12 hours shows broken images until it reloads.
- The client has only been tested against SeaweedFS. The first deploy checks one upload against the chosen service.
