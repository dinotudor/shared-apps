# Object storage

The API keeps Dish photos in object storage, through the S3 API. Any S3-compatible service works. Locally it is SeaweedFS from `compose.yaml`. The production service isn't chosen yet: it is decided with the production infrastructure, and only the settings below change. Why object storage: [ADR 0012](adr/0012-dish-photos-in-s3-compatible-object-storage.md).

The bucket stays private. The API hands the frontend signed URLs, valid for 12 hours and the same all through a 6-hour window, so browsers can cache the photos ([`packages/storage`](../packages/storage/src/storage.ts)).

## Settings

The API refuses to start without these (`apps/api/src/config.ts`). [`apps/api/.env.example`](../apps/api/.env.example) holds the local values.

| Variable | What it is |
|---|---|
| `S3_ENDPOINT` | The service's URL, such as `https://s3.<region>.amazonaws.com` for AWS S3. |
| `S3_REGION` | The region the requests are signed for. Services without regions take `auto` or `us-east-1`; their docs say which. |
| `S3_BUCKET` | The bucket's name. |
| `S3_ACCESS_KEY_ID` | The access key. |
| `S3_SECRET_ACCESS_KEY` | Its secret. A secret: never commit it, never log it. |
| `S3_FORCE_PATH_STYLE` | `true` to put the bucket in the path (`host/bucket/key`). SeaweedFS needs it; most services accept it. Defaults to `false`. |

## Local development

`docker compose up -d --wait` starts SeaweedFS on `127.0.0.1:8333` and creates the `shared-apps-dev` bucket. The values in `.env.example` match it. No account or production credentials are needed. Tests start their own SeaweedFS through Testcontainers ([`packages/storage/src/testing.ts`](../packages/storage/src/testing.ts)).

## Production

Whatever the service, set it up like this:

1. **A private bucket.** No public access: photos are served through signed URLs only.
2. **A key for the API that can read, write and delete objects in that bucket, and nothing else.**
3. **The API's environment** set in the host's secret settings, not in a file in the repository.
4. **One upload after the first deploy**, checking that the photo shows on the Dish screen and in the Dishes list. The client has only been tested against SeaweedFS.

### What the client does for compatibility

S3-compatible services differ in the AWS extensions they support, so the client uses only plain S3 calls:

- It sends no CRC checksums. Recent AWS SDKs add them by default, and some services (Google Cloud Storage among them) reject them.
- It deletes one object per call, never `DeleteObjects`, which some services lack.
- It treats a 404 on delete as success. S3 answers 204 for a missing object, but some services answer 404.

### Example: Google Cloud Storage

If production uses Google Cloud Storage, it works through its S3 interoperability (the XML API with HMAC keys). Done once, in the Google Cloud console:

1. **Create the bucket.** Cloud Storage → Buckets → Create.
   - Location type: Region. For the Always Free tier, pick `us-east1`, `us-west1` or `us-central1`.
   - Storage class: Standard.
   - Access control: Uniform. Keep "Enforce public access prevention" on.
2. **Create a service account for the API.** IAM & Admin → Service accounts → Create. Give it no project-wide role.
3. **Let it use the bucket, and only that bucket.** On the bucket's Permissions tab, grant the service account `Storage Object User` (read, create and delete objects).
4. **Turn on interoperability and create an HMAC key.** Cloud Storage → Settings → Interoperability.
   - Under "Access keys for service accounts", create a key for the service account from step 2.
   - Copy the access ID and the secret. The secret is shown once.
5. **Set the API's environment:**

   ```sh
   S3_ENDPOINT=https://storage.googleapis.com
   S3_REGION=auto
   S3_BUCKET=<the bucket from step 1>
   S3_ACCESS_KEY_ID=GOOG...
   S3_SECRET_ACCESS_KEY=<the secret from step 4>
   S3_FORCE_PATH_STYLE=true
   ```

### Rotating the key

Create a second key for the same bucket, deploy with it, then revoke the old one.
