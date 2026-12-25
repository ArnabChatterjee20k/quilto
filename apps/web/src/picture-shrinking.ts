/** Chromium shrinks in the same way with both. WebKit's "high" leaves out some of the pixels, and its "medium" is the average of them all. */
export const SHRINKING = "medium";
export const smoothingFor = (timesSmaller: number): ImageSmoothingQuality => (timesSmaller > 1 ? SHRINKING : "high");

/** Firefox doesn't know "high" smoothing, and skips pixels when it draws a picture much smaller. */
const skipsPixels = () => !("imageSmoothingQuality" in OffscreenCanvasRenderingContext2D.prototype);

/** A photomosaic draws one photo many times in nearly the same small size, so its small copies stay until the next photo. */
const MOST_KEPT_PIXELS = 1_000_000;
const kept = new Map<number, OffscreenCanvas>();
let keptOf: ImageBitmap | undefined;

/**
 * Gives `draw` the picture to draw from: itself, or a copy that is `scale` times its size. Where the browser skips pixels,
 * the copy was halved until at most half of it is left to do, because fine lines would come out as stripes otherwise.
 * `isQuick` is for the many photos of an import: the first step skips some pixels, and only the last ones are halved.
 */
export function drawShrunk(picture: ImageBitmap, timesSmaller: number, draw: (source: ImageBitmap | OffscreenCanvas, scale: number) => void, isQuick = false): void {
  if (timesSmaller <= 2 || !skipsPixels()) return draw(picture, 1);
  if (!isQuick) {
    if (keptOf !== picture) {
      for (const copy of kept.values()) free(copy);
      kept.clear();
      keptOf = picture;
    }
    const scale = 2 ** (1 - Math.ceil(Math.log2(timesSmaller)));
    const copy = kept.get(scale);
    if (copy) return draw(copy, scale);
  }
  let source: ImageBitmap | OffscreenCanvas = picture;
  let scale = 1;
  while (timesSmaller * scale > 2) {
    const by = isQuick && timesSmaller * scale > 8 ? 4 / (timesSmaller * scale) : 1 / 2;
    const smaller = shrunk(source, source.width * by, source.height * by);
    free(source);
    source = smaller;
    scale *= by;
  }
  draw(source, scale);
  if (!isQuick && source instanceof OffscreenCanvas && source.width * source.height <= MOST_KEPT_PIXELS) kept.set(scale, source);
  else free(source);
}

/** At exactly half, each pixel is the middle of four. */
function shrunk(source: ImageBitmap | OffscreenCanvas, width: number, height: number): OffscreenCanvas {
  const canvas = new OffscreenCanvas(Math.ceil(width), Math.ceil(height));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new RangeError("No memory for a smaller picture");
  context.drawImage(source, 0, 0, width, height);
  // Where the last column or row is only partly covered, it is filled from the last one of the picture.
  if (canvas.width > width) {
    context.clearRect(canvas.width - 1, 0, 1, canvas.height);
    context.drawImage(source, source.width - 1, 0, 1, source.height, canvas.width - 1, 0, 1, canvas.height);
  }
  if (canvas.height > height) {
    context.clearRect(0, canvas.height - 1, canvas.width, 1);
    context.drawImage(source, 0, source.height - 1, source.width, 1, 0, canvas.height - 1, canvas.width, 1);
  }
  return canvas;
}

/** At once instead of at some later moment. */
function free(source: ImageBitmap | OffscreenCanvas): void {
  if (source instanceof OffscreenCanvas) source.width = source.height = 0;
}
