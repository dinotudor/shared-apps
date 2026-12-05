import {
  DeleteObjectCommand,
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/** Where objects are kept: any S3-compatible service. */
export type StorageConfig = {
  /** The service's URL, such as http://127.0.0.1:8333 for the local SeaweedFS. */
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Bucket in the path (host/bucket/key) instead of the host name (bucket.host/key). */
  forcePathStyle: boolean;
};

/** A private bucket of objects, served to browsers through signed URLs. */
export type ObjectStorage = {
  put: (key: string, body: Uint8Array, contentType: string) => Promise<void>;
  delete: (key: string) => Promise<void>;
  signedUrl: (key: string) => Promise<string>;
};

const isMissingObject = (error: unknown) =>
  error instanceof NoSuchKey ||
  (error instanceof S3ServiceException && error.$metadata.httpStatusCode === 404);

/**
 * Signed URLs are signed as of the start of a fixed window of time, so every page rendered
 * in the same window gets the same URL and the browser serves the photo from its cache.
 * Each URL lasts two windows, so one handed out at the very end of a window still works
 * for a whole window more. S3 allows at most 7 days.
 */
const URL_WINDOW_MS = 6 * 60 * 60 * 1000;
const URL_LIFETIME_SECONDS = (2 * URL_WINDOW_MS) / 1000;

const windowStart = (now: Date) =>
  new Date(Math.floor(now.getTime() / URL_WINDOW_MS) * URL_WINDOW_MS);

export type StorageOptions = {
  /** The clock. Tests set it; the API uses the real one. */
  now?: () => Date;
};

/** An S3 client for the service in `config`. Also used by the test helper (testing.ts). */
export const createS3Client = (config: StorageConfig): S3Client =>
  new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: config.forcePathStyle,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    // The SDK adds CRC checksums to uploads and asks for them on downloads by default, an AWS
    // extension that Google Cloud Storage's S3 interface doesn't support. Plain S3 calls only.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });

export const createObjectStorage = (
  config: StorageConfig,
  { now = () => new Date() }: StorageOptions = {},
): ObjectStorage => {
  const client = createS3Client(config);
  const bucket = config.bucket;

  return {
    put: async (key, body, contentType) => {
      await client.send(
        new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }),
      );
    },
    // One object per call: Google Cloud Storage's S3 interface has no DeleteObjects.
    delete: async (key) => {
      try {
        await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
      } catch (error) {
        // S3 answers 204 for a key with no object, but Google Cloud Storage answers 404.
        // Either way the object is gone, which is all a caller wants.
        if (!isMissingObject(error)) throw error;
      }
    },
    signedUrl: (key) =>
      getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), {
        signingDate: windowStart(now()),
        expiresIn: URL_LIFETIME_SECONDS,
      }),
  };
};
