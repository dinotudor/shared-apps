// heic-decode ships no types. Only what photo.ts uses, from its README and index.js.
declare module "heic-decode" {
  type DecodedImage = { width: number; height: number; data: Uint8ClampedArray };
  type HeicImage = { width: number; height: number; decode: () => Promise<DecodedImage> };

  type Decode = {
    /** Decodes the first image. Throws a TypeError when `buffer` isn't HEIC. */
    (options: { buffer: Uint8Array }): Promise<DecodedImage>;
    /**
     * Every image in the file, with its size known before decoding. Call `dispose` once done:
     * the decoder's memory lives in WebAssembly, outside the garbage collector.
     */
    all: (options: { buffer: Uint8Array }) => Promise<HeicImage[] & { dispose: () => void }>;
  };

  const decode: Decode;
  export default decode;
}
