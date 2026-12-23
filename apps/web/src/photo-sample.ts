import type { Thumbnail } from "@quilto/engine";

/** Longest side of a sample. Enough for a photo's colors and a blurred swatch, and 1,000 take at most 9 MB. */
const SAMPLE_SIZE = 48;

/** A very small copy whose pixels can be read. Only for workers: reading pixels is slow. */
export function sampleOf(picture: ImageBitmap): Thumbnail {
  const scale = Math.min(1, SAMPLE_SIZE / Math.max(picture.width, picture.height));
  const width = Math.max(1, Math.round(picture.width * scale));
  const height = Math.max(1, Math.round(picture.height * scale));
  const context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true })!;
  context.imageSmoothingQuality = "high";
  context.drawImage(picture, 0, 0, width, height);
  return { width, height, pixels: context.getImageData(0, 0, width, height).data };
}
