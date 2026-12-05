# Object storage

The API keeps Dish photos in object storage, through the S3 API. Any S3-compatible service works. Locally it is SeaweedFS from `compose.yaml`. Production uses Google Cloud Storage through its S3 interoperability (the XML API with HMAC keys). Why: [ADR 0012](adr/0012-dish-photos-in-s3-compatible-object-storage.md).

The bucket stays private. The API hands the frontend signed URLs, valid for 12 hours and the same all through a 6-hour window, so browsers can cache the photos ([`packages/storage`](../packages/storage/src/storage.ts)).

## Settings

The API refuses to start without these (`apps/api/src/config.ts`). [`apps/api/.env.example`](../apps/api/.env.example) holds the local values and a Google Cloud Storage example.

| Variable | What it is |
|---|---|
| `S3_ENDPOINT` | The service's URL: `https://storage.googleapis.com` for Google Cloud Storage. AWS S3 works too, with its regional endpoint (`https://s3.<region>.amazonaws.com`). |
| `S3_REGION` | The region the requests are signed for. `auto` for Google Cloud Storage. |
| `S3_BUCKET` | The bucket's name. |
| `S3_ACCESS_KEY_ID` | The access key. For Google Cloud Storage, the HMAC key's access ID (`GOOG…`). |
| `S3_SECRET_ACCESS_KEY` | Its secret. A secret: never commit it, never log it. |
| `S3_FORCE_PATH_STYLE` | `true` to put the bucket in the path (`host/bucket/key`). SeaweedFS needs it. Defaults to `false`. |

## Local development

`docker compose up -d --wait` starts SeaweedFS on `127.0.0.1:8333` and creates the `shared-apps-dev` bucket. The values in `.env.example` match it. No account or production credentials are needed. Tests start their own SeaweedFS through Testcontainers ([`packages/storage/src/testing.ts`](../packages/storage/src/testing.ts)).

## Production: Google Cloud Storage

Done once, in the Google Cloud console, by someone who owns the project.

1. **Create the bucket.** Cloud Storage → Buckets → Create.
   - Location type: Region. For the Always Free tier, pick `us-east1`, `us-west1` or `us-central1`.
   - Storage class: Standard.
   - Access control: Uniform. Keep "Enforce public access prevention" on: the photos are served through signed URLs, never publicly.
2. **Create a service account for the API.** IAM & Admin → Service accounts → Create. Give it no project-wide role.
3. **Let it use the bucket, and only that bucket.** On the bucket's Permissions tab, grant the service account `Storage Object User` (read, create and delete objects).
4. **Turn on interoperability and create an HMAC key.** Cloud Storage → Settings → Interoperability.
   - Under "Access keys for service accounts", create a key for the service account from step 2.
   - Copy the access ID and the secret. The secret is shown once.
5. **Set the API's environment** in the host's secret settings, not in a file in the repository:

   ```sh
   S3_ENDPOINT=https://storage.googleapis.com
   S3_REGION=auto
   S3_BUCKET=<the bucket from step 1>
   S3_ACCESS_KEY_ID=GOOG...
   S3_SECRET_ACCESS_KEY=<the secret from step 4>
   S3_FORCE_PATH_STYLE=true
   ```

### What the client does for Google Cloud Storage

- It sends no CRC checksums. Recent AWS SDKs add them by default, and Google Cloud Storage's S3 interface doesn't support them.
- It deletes one object per call. Google Cloud Storage has no multi-object delete (`DeleteObjects`).
- It treats a 404 on delete as success. S3 answers 204 for a missing object, but Google Cloud Storage answers 404.

This setup hasn't been tested against real Google Cloud Storage yet. Upload a photo once after the first deploy, and check that it shows.

### Rotating the key

Create a second HMAC key for the same service account, deploy with it, then deactivate and delete the old one. A service account can hold up to 10 HMAC keys.
