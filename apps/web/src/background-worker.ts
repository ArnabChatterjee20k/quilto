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

/** Each takes a while. "worker" only loads this file. */
export type PreparedPart = "worker" | "backgrounds" | "blur";

export type BackgroundRequest =
  | { readonly task: "find colors"; readonly samples: readonly Thumbnail[] }
  | { readonly task: "decode"; readonly file: File }
  | { readonly task: "prepare"; readonly part: PreparedPart }
  | ({ readonly task: "draw swatch" } & Swatch);

export interface BackgroundAnswers {
  readonly "find colors": PhotoColor[];
  /** Null when the file can't be read. */
  readonly "decode": DecodedPicture | null;
  readonly "prepare": undefined;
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
    case "prepare": return prepare(request.part);
    case "draw swatch": return drawSwatch(request);
  }
}

async function decode(file: File): Promise<DecodedPicture> {
  const original = await createImageBitmap(file);
  try {
    const { width, height } = original;
    const scale = Math.min(1, BACKGROUND_PICTURE_SIZE / Math.max(width, height));
    const sideOf = (side: number) => Math.max(1, Math.round(side * scale));
    const bitmap = copyForGraphicsCard(original, { x: 0, y: 0, width, height }, sideOf(width), sideOf(height));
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
  const drawn = swatchCanvas.transferToImageBitmap();
  if (!(swatch as any).inMemory) return drawn;
  const copy = new OffscreenCanvas(drawn.width, drawn.height);
  copy.getContext("2d", { willReadFrequently: true })!.drawImage(drawn, 0, 0);
  drawn.close();
  return copy.transferToImageBitmap();
}

/** Graphics drivers build a part when something is first drawn with it. */
function prepare(part: PreparedPart): undefined {
  if (part === "worker") return;
  const canvas = { width: 1200, height: 800 };
  const picture = { sample: { width: 1, height: 1, pixels: new Uint8ClampedArray([128, 128, 128, 255]) }, width: 1200, height: 800 };
  const drawn = drawSwatch(part === "backgrounds"
    ? { background: { kind: "solid", color: [1, 1, 1, 1], grain: 0 }, canvas }
    : { background: { kind: "photo", photoId: "", blur: 0.5, color: [1, 1, 1, 1], grain: 0 }, canvas, picture, size: { width: 120, height: 80 } });
  if (drawn === "no graphics") return;
  drawn.close();
  // Reading waits until the graphics are done.
  const gl = swatchCanvas.getContext("webgl2")!;
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
}
