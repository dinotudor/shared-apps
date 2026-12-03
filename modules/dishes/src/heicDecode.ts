import { createRequire } from "node:module";

// heic-decode ships no types, so this module gives it the ones photo.ts uses, from its
// README and index.js. A module rather than a .d.ts, so every package that compiles
// photo.ts sees them.

type DecodedImage = { width: number; height: number; data: Uint8ClampedArray };
type HeicImage = { width: number; height: number; decode: () => Promise<DecodedImage> };

type DecodeAll = (options: {
  buffer: Uint8Array;
}) => Promise<HeicImage[] & { dispose: () => void }>;

/**
 * Every image in a HEIC file, with its size known before decoding. Throws a TypeError when
 * the bytes aren't HEIC. Call `dispose` once done: the decoder's memory lives in
 * WebAssembly, outside the garbage collector.
 */
export const decodeHeicImages = (
  createRequire(import.meta.url)("heic-decode") as { all: DecodeAll }
).all;
