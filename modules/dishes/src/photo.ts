import sharp from "sharp";
import type { Sharp } from "sharp";
import { PhotoTooLargeError, UnsupportedPhotoError } from "./errors.ts";
import { decodeHeicImages } from "./heicDecode.ts";

/** A dish photo made ready for the web, in the sizes the screens show. */
export type PreparedPhoto = {
  /** At most 1600 px on its longest side: the Dish and Edit screens. */
  full: Uint8Array;
  /** A 320 px square: the Dishes list's thumbnails. */
  thumbnail: Uint8Array;
};

/** The largest photo a member may upload: 5 MB, as sent from the phone. */
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

// A guard against decompression bombs: a small file that decodes to a huge image. Above
// the 48 MP of today's phone cameras; decoding this many takes about 200 MB of memory.
const MAX_PHOTO_PIXELS = 50_000_000;

// The types sharp reads itself. HEIC isn't one: its prebuilt libvips has no HEVC decoder.
const SHARP_FORMATS = new Set(["jpeg", "png", "webp"]);

const FULL_SIZE = 1600;
// The Dishes list shows it at 56 px: 320 covers that on 3x phone screens with a margin,
// at a small part of the full photo's bytes.
const THUMBNAIL_SIZE = 320;

const checkPixels = (width: number, height: number) => {
  if (width * height > MAX_PHOTO_PIXELS) throw new PhotoTooLargeError();
};

/** A JPEG, PNG or WebP, or null when sharp can't read the bytes as one of those. */
const readWithSharp = async (bytes: Uint8Array): Promise<Sharp | null> => {
  const metadata = await sharp(bytes)
    .metadata()
    .catch(() => null);
  if (!metadata || !SHARP_FORMATS.has(metadata.format)) return null;
  checkPixels(metadata.width, metadata.height);
  // Turned the way the camera was held, since the EXIF that says so is dropped: sharp
  // writes no metadata unless asked, so GPS and camera details never reach storage.
  return sharp(bytes, { autoOrient: true, limitInputPixels: MAX_PHOTO_PIXELS });
};

/** A HEIC photo (iPhones), or null when the bytes aren't one. */
const readHeic = async (bytes: Uint8Array): Promise<Sharp | null> => {
  // Not HEIC, or a broken file: heic-decode throws either way.
  const images = await decodeHeicImages({ buffer: bytes }).catch(() => null);
  if (!images) return null;
  try {
    const first = images.at(0);
    if (!first) return null;
    // Checked before decoding, which allocates every pixel at once.
    checkPixels(first.width, first.height);
    const { width, height, data } = await first.decode();
    // libheif applies the file's rotation itself, and the pixels carry no metadata.
    return sharp(data, { raw: { width, height, channels: 4 } });
  } finally {
    images.dispose();
  }
};

/**
 * Checks an uploaded photo and makes the sizes the screens show, as WebP. The type comes
 * from the bytes, never from the file's name or the type the browser claims. Throws
 * PhotoTooLargeError for one over MAX_PHOTO_BYTES (or too many pixels), and
 * UnsupportedPhotoError for anything but a readable JPEG, PNG, WebP or HEIC.
 */
export const preparePhoto = async (bytes: Uint8Array): Promise<PreparedPhoto> => {
  if (bytes.byteLength > MAX_PHOTO_BYTES) throw new PhotoTooLargeError();
  const source = (await readWithSharp(bytes)) ?? (await readHeic(bytes));
  if (!source) throw new UnsupportedPhotoError();

  try {
    const [full, thumbnail] = await Promise.all([
      source
        .clone()
        .resize(FULL_SIZE, FULL_SIZE, { fit: "inside", withoutEnlargement: true })
        .webp()
        .toBuffer(),
      source.clone().resize(THUMBNAIL_SIZE, THUMBNAIL_SIZE, { fit: "cover" }).webp().toBuffer(),
    ]);
    return { full, thumbnail };
  } catch (error) {
    // The header read fine but the image data didn't: most likely a truncated or broken
    // file, but possibly a fault in the image library. The cause tells them apart in logs.
    throw new UnsupportedPhotoError(undefined, { cause: error });
  }
};
