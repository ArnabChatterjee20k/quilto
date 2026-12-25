/** Whether this browser skips pixels when it draws a picture much smaller, also with "high" smoothing. Firefox does. */
let skipsPixels: boolean | undefined;

/**
 * Gives `draw` the picture to draw from: itself, or a copy that is `scale` times its size. Where the browser skips pixels,
 * the copy was halved until at most half of it is left to do, because fine lines would come out as stripes otherwise.
 */
export function drawShrunk(picture: ImageBitmap, timesSmaller: number, draw: (source: ImageBitmap | OffscreenCanvas, scale: number) => void): void {
  if (timesSmaller <= 2 || !(skipsPixels ??= doesSkipPixels())) return draw(picture, 1);
  let source: ImageBitmap | OffscreenCanvas = picture;
  let scale = 1;
  for (; timesSmaller * scale > 2; scale /= 2) {
    const width: number = source.width / 2, height: number = source.height / 2;
    const half = new OffscreenCanvas(Math.ceil(width), Math.ceil(height));
    const context = half.getContext("2d", { willReadFrequently: true });
    if (!context) throw new RangeError("No memory for a smaller picture");
    // Exactly half, so each pixel is the middle of four.
    context.drawImage(source, 0, 0, width, height);
    // An odd size leaves half a pixel at the end. That row or column comes from the last one of the picture.
    context.globalCompositeOperation = "copy";
    for (const [x, y] of [[Math.floor(width), 0], [0, Math.floor(height)]] as const) {
      if (x === half.width || y === half.height) continue;
      context.save();
      context.beginPath();
      context.rect(x, y, half.width, half.height);
      context.clip();
      context.drawImage(source, 0, 0, half.width, half.height);
      context.restore();
    }
    free(source);
    source = half;
  }
  draw(source, scale);
  free(source);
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
  small.drawImage(lines, 0, 0, 23, 2);
  const greys = small.getImageData(0, 0, 23, 1).data.filter((_, i) => i % 4 === 0);
  return Math.max(...greys) - Math.min(...greys) > 60; // An even grey when all pixels count.
}
