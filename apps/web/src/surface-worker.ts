import { createSheetDrawing } from "@quilto/renderer";
import type { SheetRequest, SurfaceSheet } from "@quilto/renderer";
import { hasWebGL } from "./picture-tiles.ts";

export interface SurfaceRequest extends SheetRequest {
  readonly id: number;
  /** Keeps the good drawing for whoever asks next, such as a picture that is saved. */
  readonly isKept: boolean;
}
export interface SurfaceAnswer {
  readonly id: number;
  /** Undefined when a newer one for the screen came first. */
  readonly sheet: SurfaceSheet | "impossible" | undefined;
  readonly problem?: string;
}

interface Drawing {
  readonly sheet: Promise<SurfaceSheet | undefined>;
  /** It goes on although the screen shows something else by now. */
  isNeeded: boolean;
}

let draw: ReturnType<typeof createSheetDrawing> | undefined;
const drawings = new Map<string, Drawing>();
let kept: { readonly key: string; readonly sheet: SurfaceSheet } | undefined;
let onScreen: string | undefined;

/** The color is laid over it later. */
const keyOf = ({ background: { surface, centimeter, angle }, canvas: { width, height }, side, isQuick }: SheetRequest) => [surface, centimeter, angle, width, height, side, isQuick].join();

addEventListener("message", async ({ data: request }: MessageEvent<SurfaceRequest>) => {
  const { id } = request;
  try {
    const sheet = await sheetFor(request);
    // Several can wait for one drawing.
    const answer = sheet && typeof sheet === "object" ? { ...sheet, pixels: sheet.pixels.slice() } : sheet;
    postMessage({ id, sheet: answer } satisfies SurfaceAnswer, { transfer: answer && typeof answer === "object" ? [answer.pixels.buffer] : [] });
  } catch (error) {
    postMessage({ id, sheet: undefined, problem: String(error) } satisfies SurfaceAnswer);
  }
});

async function sheetFor(request: SurfaceRequest): Promise<SurfaceSheet | "impossible" | undefined> {
  if (!draw && !hasWebGL()) return "impossible";
  draw ??= createSheetDrawing();
  const key = keyOf(request);
  if (request.isForScreen) onScreen = key;
  if (kept?.key === key) return kept.sheet;
  let drawing = drawings.get(key);
  if (!drawing) {
    const started: Drawing = { isNeeded: false, sheet: draw(request, () => !started.isNeeded && onScreen !== key).finally(() => drawings.delete(key)) };
    drawings.set(key, (drawing = started));
  }
  if (!request.isForScreen) drawing.isNeeded = true;
  const sheet = await drawing.sheet;
  if (sheet && request.isKept && !request.isQuick) kept = { key, sheet };
  return sheet;
}
