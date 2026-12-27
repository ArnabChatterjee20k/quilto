import { createSheetDrawing, GraphicsLost } from "@quilto/renderer";
import type { SheetRequest, SurfaceSheet } from "@quilto/renderer";
import { hasWebGL } from "./picture-tiles.ts";

export interface SurfaceRequest extends SheetRequest {
  readonly id: number;
  /** Wants to hear that it goes on, to tell slow from stuck. */
  readonly wantsNews?: boolean;
}
/** Every now and then, before the answer. */
export interface SurfaceNews {
  readonly id: number;
  readonly isGoingOn: true;
}
export interface SurfaceAnswer {
  readonly id: number;
  /** Undefined when a newer one for the screen came first. */
  readonly sheet: SurfaceSheet | "impossible" | undefined;
  readonly problem?: string;
}
const NEWS_EVERY_MS = 1000;
let toldAt = 0;
/** Requests that want news and have no answer yet. */
const wantNews = new Set<number>();

interface Drawing {
  readonly sheet: Promise<SurfaceSheet | "impossible" | undefined>;
  /** It goes on although the screen shows something else by now. */
  isNeeded: boolean;
}

/** How long to wait before each new try, when the graphics start anew. The first ones after that can fail as well. */
const TRY_AGAIN_AFTER_MS = [0, 300, 1000, 3000];

let draw: ReturnType<typeof createSheetDrawing> | undefined;
let hasDrawn = false;
const drawings = new Map<string, Drawing>();
/** The last good one for the screen, for a picture that is saved later. */
let kept: { readonly key: string; readonly area: string; readonly sheet: SurfaceSheet } | undefined;
let onScreen: string | undefined;
/** What is being drawn roughly for the screen now. */
const firstForScreen = new Set<Promise<unknown>>();

/** The color is laid over it later. */
const keyOf = ({ background: { surface, centimeter, angle }, canvas: { width, height }, side, isQuick }: SheetRequest) => [surface, centimeter, angle, width, height, side, isQuick].join();
const areaOf = ({ background: { surface, centimeter, angle }, canvas: { width, height } }: SheetRequest) => [surface, centimeter, angle, width, height].join();

addEventListener("message", async ({ data: request }: MessageEvent<SurfaceRequest>) => {
  const { id } = request;
  if (request.wantsNews) wantNews.add(id);
  try {
    const sheet = await sheetFor(request);
    // Several can wait for one drawing.
    const answer = sheet && typeof sheet === "object" ? { ...sheet, pixels: sheet.pixels.slice() } : sheet;
    postMessage({ id, sheet: answer } satisfies SurfaceAnswer, { transfer: answer && typeof answer === "object" ? [answer.pixels.buffer] : [] });
  } catch (error) {
    postMessage({ id, sheet: undefined, problem: String(error) } satisfies SurfaceAnswer);
  } finally {
    wantNews.delete(id);
  }
});

async function sheetFor(request: SurfaceRequest): Promise<SurfaceSheet | "impossible" | undefined> {
  if (!hasDrawn && !hasWebGL()) return "impossible";
  hasDrawn = true;
  const key = keyOf(request);
  if (request.isForScreen) onScreen = key;
  // It outlives the graphics, so after they started anew it is there at once.
  if (kept?.key === key || (request.isQuick && kept?.area === areaOf(request))) return kept!.sheet;
  // The graphics do one thing at a time, and the screen has only a color until then. The good one takes far longer, so previews don't wait for it.
  while (!request.isForScreen && !drawings.has(key) && firstForScreen.size > 0) await Promise.allSettled(firstForScreen);
  let drawing = drawings.get(key);
  if (!drawing) {
    const started: Drawing = { isNeeded: false, sheet: drawn(request, () => {
      if (performance.now() - toldAt > NEWS_EVERY_MS) {
        toldAt = performance.now();
        for (const id of wantNews) postMessage({ id, isGoingOn: true } satisfies SurfaceNews);
      }
      return !started.isNeeded && onScreen !== key;
    }).finally(() => drawings.delete(key)) };
    drawings.set(key, (drawing = started));
  }
  if (!request.isForScreen) drawing.isNeeded = true;
  if (request.isForScreen && request.isQuick) firstForScreen.add(drawing.sheet);
  const sheet = await drawing.sheet.finally(() => firstForScreen.delete(drawing.sheet));
  if (sheet && sheet !== "impossible" && request.isForScreen && !request.isQuick) kept = { key, area: areaOf(request), sheet };
  return sheet;
}

/** Also when the graphics start anew in the middle of it, or did before. When they don't come back, whoever asked has to draw it. */
async function drawn(request: SurfaceRequest, isOver: () => boolean): Promise<SurfaceSheet | "impossible" | undefined> {
  for (const pause of [...TRY_AGAIN_AFTER_MS, undefined]) {
    let own = draw;
    try {
      own = draw ??= createSheetDrawing();
      return await own(request, isOver);
    } catch (error) {
      if (own && !(error instanceof GraphicsLost)) throw error; // A part of the program wasn't loaded.
      if (draw === own) draw = undefined;
    }
    if (pause === undefined) break;
    await new Promise((resolve) => setTimeout(resolve, pause));
    if (isOver()) return undefined;
  }
  return "impossible";
}
