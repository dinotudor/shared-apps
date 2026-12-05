# 0012. Dish photos in S3-compatible object storage

- Status: accepted
- Date: 2026-12-05
- Issue: #23

## Context

Members add a photo to a dish (brief 3.1). Photos are files of up to 5 MB, read far more often than written, and the app's only data store so far is PostgreSQL. The playbook's ADR 0007 says another store needs an ADR.

Production runs on one small VPS. The photos should live outside it, so a lost or replaced server doesn't lose them, and they shouldn't make the server's disk or the database grow. Running costs should stay at or near zero.

## Decision

1. **Dish photos go to object storage, through the S3 API.** PostgreSQL keeps only each dish's photo key (`dishes.dish.photo_key`). `packages/storage` wraps the AWS SDK v3 in a small `ObjectStorage` (`put`, `delete`, `signedUrl`), so modules don't depend on the SDK.
2. **Production: Google Cloud Storage**, through its S3 interoperability (HMAC keys, `https://storage.googleapis.com`), in a US region of the Always Free tier. The client sends no CRC checksums and deletes one object per call, because Google Cloud Storage supports neither.
3. **Locally and in tests: SeaweedFS** (`weed mini`), in `compose.yaml` and through Testcontainers. MinIO's free images were discontinued in October 2025, and LocalStack needs an account token since 2026.
4. **The bucket is private.** The API hands out presigned GET URLs. Each is signed as of the start of a 6-hour window and lasts 12 hours, so pages rendered in the same window get the same URL and browsers can cache the photo.
5. **Every `S3_*` setting is required.** The API refuses to start without them, so a missing value shows at deploy time, not at the first upload.

The setup steps and settings are in [docs/object-storage.md](../object-storage.md).

## Consequences

- A second store to run: one bucket and one HMAC key to create and rotate, and a third service in `compose.yaml`.
- Any S3-compatible service can replace Google Cloud Storage by changing the settings, including AWS S3 with its regional endpoint.
- A database backup doesn't include the photos. Restoring an old backup can point dishes at photos that were since deleted; they show as broken images.
- A failed delete leaves unused objects in the bucket. They are logged; a clean-up job is #123.
- Photo URLs expire, so a page left open for more than 12 hours shows broken images until it reloads.
- The Google Cloud Storage setup hasn't been tested against the real service yet.
