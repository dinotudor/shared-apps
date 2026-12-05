import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { PhotoTooLargeError, UnsupportedPhotoError } from "../src/errors.ts";
import { preparePhoto } from "../src/photo.ts";

/** A solid-colour image of this size, in this format: a stand-in for a phone photo. */
const image = (width: number, height: number, format: "jpeg" | "png" | "webp" | "gif") =>
  sharp({ create: { width, height, channels: 3, background: { r: 200, g: 80, b: 40 } } })
    .toFormat(format)
    .toBuffer();

/** `bytes`, padded with zeros to `length`. A JPEG decoder ignores what follows its end. */
const paddedTo = (bytes: Uint8Array, length: number) => {
  const padded = new Uint8Array(length);
  padded.set(bytes);
  return padded;
};

const fixture = (name: string) => readFile(new URL(`fixtures/${name}`, import.meta.url));

const sizeOf = async (bytes: Uint8Array) => {
  const { width, height, format } = await sharp(bytes).metadata();
  return { width, height, format };
};

describe("preparing a dish photo", () => {
  it("shrinks a large JPEG to WebP, 1600 px on its longest side", async () => {
    const { full } = await preparePhoto(await image(4000, 3000, "jpeg"));

    expect(await sizeOf(full)).toEqual({ width: 1600, height: 1200, format: "webp" });
  });

  it("crops a 320 px square WebP thumbnail from the middle", async () => {
    const { thumbnail } = await preparePhoto(await image(4000, 3000, "jpeg"));

    expect(await sizeOf(thumbnail)).toEqual({ width: 320, height: 320, format: "webp" });
  });

  it("doesn't enlarge a photo smaller than web size", async () => {
    const { full } = await preparePhoto(await image(800, 600, "jpeg"));

    expect(await sizeOf(full)).toEqual({ width: 800, height: 600, format: "webp" });
  });

  it("turns a photo the way the phone's camera says it was held", async () => {
    // Stored as 300 x 200, with EXIF orientation 6: "rotate 90° clockwise to show".
    const sideways = await sharp(await image(300, 200, "jpeg"))
      .withMetadata({ orientation: 6 })
      .toBuffer();

    const { full } = await preparePhoto(sideways);

    expect(await sizeOf(full)).toMatchObject({ width: 200, height: 300 });
  });

  it("keeps none of the photo's metadata, such as where it was taken", async () => {
    const withLocation = await sharp(await image(300, 200, "jpeg"))
      .withExif({ IFD3: { GPSLatitudeRef: "S", GPSLatitude: "23/1 33/1 0/1" } })
      .toBuffer();
    expect((await sharp(withLocation).metadata()).exif).toBeDefined();

    const { full, thumbnail } = await preparePhoto(withLocation);

    expect((await sharp(full).metadata()).exif).toBeUndefined();
    expect((await sharp(thumbnail).metadata()).exif).toBeUndefined();
  });

  it("accepts a photo of exactly 5 MB", async () => {
    const photo = paddedTo(await image(300, 200, "jpeg"), 5 * 1024 * 1024);

    await expect(preparePhoto(photo)).resolves.toBeDefined();
  });

  it("refuses a photo over 5 MB", async () => {
    const photo = paddedTo(await image(300, 200, "jpeg"), 5 * 1024 * 1024 + 1);

    await expect(preparePhoto(photo)).rejects.toThrow(PhotoTooLargeError);
  });

  it.each(["png", "webp"] as const)("accepts a %s photo", async (format) => {
    const { full } = await preparePhoto(await image(300, 200, format));

    expect(await sizeOf(full)).toEqual({ width: 300, height: 200, format: "webp" });
  });

  it("refuses a GIF, which isn't one of the photo types", async () => {
    await expect(preparePhoto(await image(300, 200, "gif"))).rejects.toThrow(UnsupportedPhotoError);
  });

  it("refuses a file that isn't an image", async () => {
    const pdf = new TextEncoder().encode("%PDF-1.7\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\n");

    await expect(preparePhoto(pdf)).rejects.toThrow(UnsupportedPhotoError);
  });

  it("refuses a file that starts like a JPEG but isn't one", async () => {
    const broken = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);

    await expect(preparePhoto(broken)).rejects.toThrow(UnsupportedPhotoError);
  });

  it("refuses a JPEG cut short, keeping the image library's error as the cause", async () => {
    const jpeg = await sharp({
      create: {
        width: 400,
        height: 300,
        channels: 3,
        background: { r: 0, g: 0, b: 0 },
        noise: { type: "gaussian", mean: 128, sigma: 30 },
      },
    })
      .jpeg()
      .toBuffer();
    // The header reads fine; the image data stops halfway.
    const cut = new Uint8Array(jpeg.subarray(0, Math.floor(jpeg.length / 2)));

    const error: unknown = await preparePhoto(cut).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(UnsupportedPhotoError);
    expect((error as Error).cause).toBeInstanceOf(Error);
  });

  it("accepts a HEIC photo, as iPhones take them", async () => {
    const { full } = await preparePhoto(await fixture("landscape-300x200.heic"));

    expect(await sizeOf(full)).toEqual({ width: 300, height: 200, format: "webp" });
  });

  // A small file can hold a huge image: these are well under 5 MB, but 56 megapixels.
  it("refuses a photo with more pixels than a phone camera takes", async () => {
    const huge = await sharp({
      create: { width: 8000, height: 7000, channels: 3, background: { r: 0, g: 0, b: 0 } },
    })
      .png()
      .toBuffer();

    await expect(preparePhoto(huge)).rejects.toThrow(PhotoTooLargeError);
  });

  it("refuses a HEIC photo with more pixels than a phone camera takes", async () => {
    await expect(preparePhoto(await fixture("huge-8000x7000.heic"))).rejects.toThrow(
      PhotoTooLargeError,
    );
  });
});
