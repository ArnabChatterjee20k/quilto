/** Whether this browser skips pixels when it draws a picture much smaller, also with "high" smoothing. Firefox does. */
let skipsPixels: boolean | undefined;

/** A photomosaic draws one photo many times in the same small size. */
const MOST_KEPT_PIXELS = 1_000_000;
let kept: { readonly picture: ImageBitmap; readonly source: OffscreenCanvas; readonly scale: number } | undefined;

/**
 * Gives `draw` the picture to draw from: itself, or a copy that is `scale` times its size. Where the browser skips pixels,
 * the copy was halved until at most half of it is left to do, because fine lines would come out as stripes otherwise.
 * `isQuick` is for the many photos of an import: the first step skips some pixels, and only the last ones are halved.
 */
export function drawShrunk(picture: ImageBitmap, timesSmaller: number, draw: (source: ImageBitmap | OffscreenCanvas, scale: number) => void, isQuick = false): void {
  if (timesSmaller <= 2 || !(skipsPixels ??= doesSkipPixels())) return draw(picture, 1);
  const needed = timesSmaller * (kept?.scale ?? 0);
  if (kept?.picture === picture && needed > 1 && needed <= 2) return draw(kept.source, kept.scale);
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
  if (kept) free(kept.source);
  kept = undefined;
  if (!isQuick && source instanceof OffscreenCanvas && source.width * source.height <= MOST_KEPT_PIXELS) kept = { picture, source, scale };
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

function doesSkipPixels(): boolean {
  const lines = new OffscreenCanvas(400, 32);
  const context = lines.getContext("2d", { willReadFrequently: true })!;
  context.fillRect(0, 0, 400, 32);
  context.fillStyle = "#fff";
  for (let x = 0; x < 400; x += 8) context.fillRect(x, 0, 4, 32);
  const small = new OffscreenCanvas(23, 2).getContext("2d", { willReadFrequently: true })!;
  small.imageSmoothingQuality = "high";
  // WebKit skips some of a canvas, but none of a photo.
  const picture = lines.transferToImageBitmap();
  small.drawImage(picture, 0, 0, 23, 2);
  picture.close();
  const greys = small.getImageData(0, 0, 23, 1).data.filter((_, i) => i % 4 === 0);
  return Math.max(...greys) - Math.min(...greys) > 60; // An even grey when all pixels count.
}
