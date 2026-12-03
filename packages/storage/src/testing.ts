import { randomUUID } from "node:crypto";
import { CreateBucketCommand, S3Client } from "@aws-sdk/client-s3";
import { GenericContainer, Wait } from "testcontainers";
import type { StartedTestContainer } from "testcontainers";
import type { ObjectStorage, StorageConfig } from "./storage.ts";

// Keep in step with compose.yaml, so tests run on the version used locally.
const SEAWEEDFS_IMAGE = "chrislusf/seaweedfs:4.54";
const S3_PORT = 8333;
// Test-only credentials for a container that lives as long as the test file.
const ACCESS_KEY_ID = "test-access-key";
const SECRET_ACCESS_KEY = "test-secret-key";

// One container per test file (Vitest isolates module state per file), and a new bucket
// in it per call, like startEmptyDatabase in @shared-apps/db/testing.
let container: Promise<StartedTestContainer> | undefined;

const startContainer = () =>
  new GenericContainer(SEAWEEDFS_IMAGE)
    .withCommand(["mini", "-dir=/data"])
    .withEnvironment({ AWS_ACCESS_KEY_ID: ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY: SECRET_ACCESS_KEY })
    .withExposedPorts(S3_PORT)
    // S3 answers once mini has started every part; 403 is S3 refusing an unsigned call.
    .withWaitStrategy(Wait.forHttp("/", S3_PORT).forStatusCode(403))
    .start();

/** A new, empty bucket in a local SeaweedFS that no other test uses. */
export const startTestStorage = async (): Promise<StorageConfig> => {
  container ??= startContainer();
  const started = await container;
  const config: StorageConfig = {
    endpoint: `http://${started.getHost()}:${String(started.getMappedPort(S3_PORT))}`,
    region: "us-east-1",
    bucket: `test-${randomUUID()}`,
    accessKeyId: ACCESS_KEY_ID,
    secretAccessKey: SECRET_ACCESS_KEY,
    forcePathStyle: true,
  };
  const client = new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: true,
    credentials: { accessKeyId: ACCESS_KEY_ID, secretAccessKey: SECRET_ACCESS_KEY },
  });
  try {
    await client.send(new CreateBucketCommand({ Bucket: config.bucket }));
  } finally {
    client.destroy();
  }
  return config;
};

const unexpected = () =>
  Promise.reject(new Error("this test's storage is not for use: start one with startTestStorage"));

/** Storage for tests that never store an object: any call fails the test. */
export const unusedStorage: ObjectStorage = {
  put: unexpected,
  delete: unexpected,
  signedUrl: unexpected,
};
