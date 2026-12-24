import { photoColors } from "@quilto/engine";
import type { PhotoColor, Thumbnail } from "@quilto/engine";
import { BACKGROUND_PICTURE_SIZE } from "@quilto/renderer";
import { sampleOf } from "./photo-sample.ts";
import { copyForGraphicsCard } from "./picture-copy.ts";
import { hasWebGL } from "./picture-tiles.ts";
import { createSwatchDrawing } from "./swatch-drawing.ts";
import type { Swatch } from "./swatch-drawing.ts";

/** A decoded picture for the background, upright. `width` and `height` are the original's. */
export interface DecodedPicture {
  readonly bitmap: ImageBitmap;
  readonly width: number;
  readonly height: number;
  readonly sample: Thumbnail;
}

export type BackgroundRequest =
  | { readonly task: "find colors"; readonly samples: readonly Thumbnail[] }
  | { readonly task: "decode"; readonly file: File }
  | ({ readonly task: "draw swatch" } & Swatch);

export interface BackgroundAnswers {
  readonly "find colors": PhotoColor[];
  /** Null when the file can't be read. */
  readonly "decode": DecodedPicture | null;
  /** The page has to draw it when this worker has no WebGL2. */
  readonly "draw swatch": ImageBitmap | "no graphics";
}

let drawOnCanvas: ReturnType<typeof createSwatchDrawing> | undefined;
let swatchCanvas = new OffscreenCanvas(1, 1);

addEventListener("message", async ({ data: { id, request } }: MessageEvent<{ id: number; request: BackgroundRequest }>) => {
  try {
    const answer = await answerTo(request);
    const transfer = answer instanceof ImageBitmap ? [answer] : answer && typeof answer === "object" && "bitmap" in answer ? [answer.bitmap] : [];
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
    const sideOf = (side: number) => Math.max(1, Math.round(side * scale));
    const bitmap = await copyForGraphicsCard(original, { x: 0, y: 0, width, height }, sideOf(width), sideOf(height));
    return { bitmap, width, height, sample: sampleOf(bitmap) };
  } finally {
    original.close();
  }
}

function drawSwatch(swatch: Swatch): ImageBitmap | "no graphics" {
  if (!drawOnCanvas && !hasWebGL()) return "no graphics";
  try {
    drawOnCanvas ??= createSwatchDrawing(swatchCanvas);
    drawOnCanvas(swatch);
  } catch {
    // They may only have stopped for a moment, and a new canvas doesn't have to wait until this one gets them back.
    swatchCanvas = new OffscreenCanvas(1, 1);
    drawOnCanvas = createSwatchDrawing(swatchCanvas);
    drawOnCanvas(swatch);
  }
  return swatchCanvas.transferToImageBitmap();
}
