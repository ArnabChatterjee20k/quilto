import { drawShrunk, smoothingFor } from "./picture-shrinking.ts";

/** In pixels of the original. */
export interface PicturePart {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * A copy of a part in another size, for the graphics card. It is drawn on a canvas, because Chromium skips pixels when
 * createImageBitmap crops and shrinks at once. The canvas is in ordinary memory and handed over, not copied with
 * createImageBitmap: see `createBitmapUpload` in the renderer.
 */
export function copyForGraphicsCard(original: ImageBitmap, { x, y, width, height }: PicturePart, copyWidth: number, copyHeight: number): ImageBitmap {
  const canvas = new OffscreenCanvas(copyWidth, copyHeight);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new RangeError("No memory for a copy of a picture");
  const timesSmaller = Math.min(width / copyWidth, height / copyHeight);
  context.imageSmoothingQuality = smoothingFor(timesSmaller);
  drawShrunk(original, timesSmaller, (source, scale) =>
    context.drawImage(source, x * scale, y * scale, width * scale, height * scale, 0, 0, copyWidth, copyHeight));
  return canvas.transferToImageBitmap();
}
