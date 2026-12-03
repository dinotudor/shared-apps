import { beforeAll, describe, expect, it } from "vitest";
import { createObjectStorage } from "../src/index.ts";
import type { StorageConfig } from "../src/index.ts";
import { startTestStorage } from "../src/testing.ts";

let config: StorageConfig;

beforeAll(async () => {
  config = await startTestStorage();
});

const bytes = new Uint8Array([1, 2, 3, 4, 5]);

describe("object storage", () => {
  it("serves a stored object at its signed URL, with its content type", async () => {
    const storage = createObjectStorage(config);

    await storage.put("dishes/a/full.webp", bytes, "image/webp");
    const response = await fetch(await storage.signedUrl("dishes/a/full.webp"));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
  });

  it("stops serving an object once it is deleted", async () => {
    const storage = createObjectStorage(config);
    await storage.put("dishes/b/full.webp", bytes, "image/webp");

    await storage.delete("dishes/b/full.webp");

    expect((await fetch(await storage.signedUrl("dishes/b/full.webp"))).status).toBe(404);
  });

  it("deletes a key that has no object without failing", async () => {
    const storage = createObjectStorage(config);

    await expect(storage.delete("dishes/missing/full.webp")).resolves.toBeUndefined();
  });

  it("gives the same URL for an object all through one 6-hour window, so browsers can cache it", async () => {
    let now = new Date("2026-12-02T06:00:00Z");
    const storage = createObjectStorage(config, { now: () => now });

    const first = await storage.signedUrl("dishes/c/full.webp");
    now = new Date("2026-12-02T11:59:59Z");
    const sameWindow = await storage.signedUrl("dishes/c/full.webp");
    now = new Date("2026-12-02T12:00:00Z");
    const nextWindow = await storage.signedUrl("dishes/c/full.webp");

    expect(sameWindow).toBe(first);
    expect(nextWindow).not.toBe(first);
  });

  it("signs a URL that stays valid for 12 hours from the start of its window", async () => {
    const storage = createObjectStorage(config, { now: () => new Date("2026-12-02T08:30:00Z") });

    const url = new URL(await storage.signedUrl("dishes/c/full.webp"));

    expect(url.searchParams.get("X-Amz-Date")).toBe("20261202T060000Z");
    expect(url.searchParams.get("X-Amz-Expires")).toBe(String(12 * 60 * 60));
  });

  // Google Cloud Storage's S3 interface doesn't know the AWS SDK's checksum extensions.
  it("signs URLs without the AWS-only checksum parameter, for Google Cloud Storage", async () => {
    const storage = createObjectStorage(config);

    const url = new URL(await storage.signedUrl("dishes/c/full.webp"));

    expect(url.searchParams.has("x-amz-checksum-mode")).toBe(false);
  });
});
