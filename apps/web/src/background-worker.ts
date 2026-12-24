import { photoColors } from "@quilto/engine";
import type { Background, CanvasSize, PhotoColor, Thumbnail } from "@quilto/engine";
import { BACKGROUND_PICTURE_SIZE, createRenderer } from "@quilto/renderer";
import type { Renderer } from "@quilto/renderer";
import { sampleOf } from "./photo-sample.ts";

/** A decoded picture for the background, upright. `width` and `height` are the original's. */
export interface DecodedPicture {
  readonly bitmap: ImageBitmap;
  readonly width: number;
  readonly height: number;
  readonly sample: Thumbnail;
}

/** A small copy of the picture that a swatch shows, and the original's size. */
export interface SwatchPicture {
  readonly sample: Thumbnail;
  readonly width: number;
  readonly height: number;
}

export type BackgroundRequest =
  | { readonly task: "find colors"; readonly samples: readonly Thumbnail[] }
  | { readonly task: "decode"; readonly file: File }
  | { readonly task: "draw swatch"; readonly background: Background; readonly canvas: CanvasSize; readonly picture?: SwatchPicture;
      /** The whole canvas in this many pixels, instead of a swatch. */
      readonly size?: CanvasSize };

export interface BackgroundAnswers {
  readonly "find colors": PhotoColor[];
  /** Null when the file can't be read. */
  readonly "decode": DecodedPicture | null;
  readonly "draw swatch": ImageBitmap;
}

/** Pixels along each side of a swatch. */
const SWATCH_SIZE = 96;
const PIXELS_PER_CSS_PIXEL = 2;

let swatchCanvas: OffscreenCanvas | undefined;
let swatchRenderer: Renderer | undefined;

addEventListener("message", async ({ data: { id, request } }: MessageEvent<{ id: number; request: BackgroundRequest }>) => {
  try {
    const answer = await answerTo(request);
    const transfer = answer instanceof ImageBitmap ? [answer] : answer && "bitmap" in answer ? [answer.bitmap] : [];
    postMessage({ id, answer }, { transfer });
  } catch {
    postMessage({ id, answer: null });
  }
});

function answerTo(request: BackgroundRequest) {
  switch (request.task) {
    case "find colors": return photoColors(request.samples);
    case "decode": return decode(request.file);
    case "draw swatch": return drawSwatch(request);
  }
}

async function decode(file: File): Promise<DecodedPicture> {
  const original = await createImageBitmap(file);
  try {
    const { width, height } = original;
    const scale = Math.min(1, BACKGROUND_PICTURE_SIZE / Math.max(width, height));
    const bitmap = await createImageBitmap(original, {
      resizeWidth: Math.max(1, Math.round(width * scale)), resizeHeight: Math.max(1, Math.round(height * scale)), resizeQuality: "high",
    });
    return { bitmap, width, height, sample: sampleOf(bitmap) };
  } finally {
    original.close();
  }
}

/** Drawn by the collage's own renderer, so a swatch can't look different from what it stands for. */
async function drawSwatch({ background, canvas, picture, size }: Extract<BackgroundRequest, { task: "draw swatch" }>): Promise<ImageBitmap> {
  const bitmap = picture ? await createImageBitmap(new ImageData(new Uint8ClampedArray(picture.sample.pixels), picture.sample.width, picture.sample.height)) : undefined;
  // From here on nothing waits, so two swatches can't mix.
  swatchCanvas ??= new OffscreenCanvas(SWATCH_SIZE, SWATCH_SIZE);
  // It only uses what both kinds of canvas have.
  swatchRenderer ??= createRenderer(swatchCanvas as unknown as HTMLCanvasElement, { showsCheckerboard: true, onRestored() {} });
  const side = SWATCH_SIZE / PIXELS_PER_CSS_PIXEL;
  // Pictures are shown as on the collage's canvas, patterns close enough to see, anything else on a square.
  const area = picture || size ? canvas : { width: side, height: side };
  const shown = background.kind === "pattern" && !size ? { ...background, spacing: side / 3 } : background;
  const scale = size ? size.width / canvas.width : side / Math.min(area.width, area.height);
  const fromCorner = size !== undefined || (background.kind === "image" && background.fit === "tile");
  if (size) swatchRenderer.resize(size.width, size.height, 1);
  else swatchRenderer.resize(side, side, PIXELS_PER_CSS_PIXEL);
  swatchRenderer.setCollage({ canvas: area, layout: { kind: "grid", columns: 1 }, margin: 0, gap: 0, cornerRadius: 0, background: shown }, [], new Float32Array());
  if (picture && bitmap && (background.kind === "image" || background.kind === "photo")) {
    const id = background.kind === "image" ? background.imageId : background.photoId;
    swatchRenderer.setBackgroundPicture({ request: swatchRenderer.requestBackgroundPicture(), kind: background.kind, id, bitmap, width: picture.width, height: picture.height });
  }
  bitmap?.close();
  swatchRenderer.setView({ scale, offsetX: fromCorner ? 0 : (side - area.width * scale) / 2, offsetY: fromCorner ? 0 : (side - area.height * scale) / 2 });
  swatchRenderer.draw();
  return swatchCanvas.transferToImageBitmap();
}
