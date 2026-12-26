import type { Thumbnail } from "@quilto/engine";
import { readPhotoShape } from "./photo-shape.ts";
import { SHRINKING } from "./picture-shrinking.ts";
import { decodeSmaller, smallerBy, tryReadingSmaller } from "./smaller-decoding.ts";

/** Longest side of a sample. Enough for a photo's colors and a blurred swatch, and 1,000 take at most 9 MB. */
const SAMPLE_SIZE = 48;

/** A very small copy whose pixels can be read. Only for workers: reading pixels is slow. */
export function sampleOf(picture: ImageBitmap, size = SAMPLE_SIZE): Thumbnail {
  const scale = Math.min(1, size / Math.max(picture.width, picture.height));
  const width = Math.max(1, Math.round(picture.width * scale));
  const height = Math.max(1, Math.round(picture.height * scale));
  const context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true })!;
  context.imageSmoothingQuality = SHRINKING;
  context.drawImage(picture, 0, 0, width, height);
  return { width, height, pixels: context.getImageData(0, 0, width, height).data };
}

/** For the page itself: one small enough that reading its pixels takes no time that shows. Where the browser can, the photo is never there in full. */
export async function smallCopyOf(file: File, size: number): Promise<Thumbnail> {
  const [shape] = await Promise.all([readPhotoShape(file), tryReadingSmaller()]);
  const by = shape ? smallerBy({ file, ...shape }, Math.max(shape.width, shape.height) / size) : 1;
  const picture = (shape && by > 1 ? await decodeSmaller({ file, ...shape }, by) : undefined) ?? (await createImageBitmap(file));
  try {
    return sampleOf(picture, size);
  } finally {
    picture.close();
  }
}

/** For the graphics card, so from a canvas in ordinary memory: see `copyForGraphicsCard`. */
export function bitmapOf({ width, height, pixels }: Thumbnail): ImageBitmap {
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext("2d", { willReadFrequently: true })!.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
  return canvas.transferToImageBitmap();
}
