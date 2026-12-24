import type { View } from "@quilto/engine";
import { captionsAsText, drawCaptions, placeCaptions } from "./captions.ts";
import type { CaptionsOfPhotos, PlacedCaption } from "./captions.ts";
import { hasTextFonts, loadedFileCount, loadTextFonts } from "./text-fonts.ts";

/** While the collage moves, captions move along as a picture. They are drawn again this long after it stopped. */
const STILL_MS = 200;
/** Until then they are only drawn when some that weren't in sight come into view, and once in this many frames, so that a slow device doesn't draw them all the time. */
const MOVING_FRAMES = 15;
/** CSS pixels. */
const SMALLEST_LETTERS = 5;

/** The captions over the photos on screen. */
export interface CaptionLayer {
  /** Call it in every frame. `shown` is the same object until something about it changes. Undefined when there are none, or while they would be in the way. */
  show(shown: CaptionsOfPhotos | undefined, view: View): void;
  /** The window has another size or pixel ratio. */
  noteResized(): void;
  /** Tries again to load the font. */
  loadFont(): void;
}

/** `onFontArrived` runs when captions look different now, although nothing about them changed. */
export function createCaptionLayer(canvas: HTMLCanvasElement, collage: HTMLElement, requestFrame: () => void, onFontArrived: () => void): CaptionLayer {
  let shown: CaptionsOfPhotos | undefined;
  let placed: readonly PlacedCaption[] = [];
  /** The font files that were there. */
  let drawnFor = -1;
  let drawnView: View = { scale: 1, offsetX: 0, offsetY: 0 };
  let framesSince = 0;
  let isStill = false;
  /** In CSS pixels. Kept, because reading it in every frame can make the browser lay out the page again. */
  let room: { readonly width: number; readonly height: number } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The words whose fonts were asked for. */
  let fontFor: string | undefined;

  function draw(view: View): void {
    room ??= { width: collage.clientWidth, height: collage.clientHeight };
    const [width, height] = [Math.round(room.width * devicePixelRatio), Math.round(room.height * devicePixelRatio)];
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const context = canvas.getContext("2d")!;
    context.clearRect(0, 0, width, height);
    const inPixels = { scale: view.scale * devicePixelRatio, offsetX: view.offsetX * devicePixelRatio, offsetY: view.offsetY * devicePixelRatio };
    drawCaptions(context, placed, shown!, inPixels, SMALLEST_LETTERS * devicePixelRatio);
    canvas.style.transform = "";
    [drawnView, framesSince, isStill] = [view, 0, false];
    clearTimeout(timer);
  }

  /** Whether there is a part of the collage in the window now that was outside of it when the captions were drawn. */
  function isMoreInSight(view: View): boolean {
    const { width, height } = shown!.collage.canvas;
    const seen = ({ scale, offsetX, offsetY }: View) => [
      Math.max(0, -offsetX / scale), Math.max(0, -offsetY / scale), -Math.min(width, (room!.width - offsetX) / scale), -Math.min(height, (room!.height - offsetY) / scale),
    ];
    const before = seen(drawnView);
    return seen(view).some((edge, i) => edge < before[i]! - 1 / view.scale);
  }

  function loadFont(retries = false): void {
    if (!shown) return;
    const texts = captionsAsText(shown);
    fontFor = JSON.stringify(texts);
    const wasMissing = !hasTextFonts(texts);
    void loadTextFonts(texts, retries).then(() => wasMissing && onFontArrived(), () => undefined).then(requestFrame);
  }
  addEventListener("online", () => loadFont(true));

  return {
    show(next, view) {
      canvas.hidden = next === undefined;
      if (!next) {
        [shown, drawnFor, fontFor] = [undefined, -1, undefined];
        return clearTimeout(timer);
      }
      const fileCount = loadedFileCount();
      const isOther = next !== shown || drawnFor !== fileCount;
      if (next !== shown) {
        shown = next;
        if (fontFor !== JSON.stringify(captionsAsText(next))) loadFont();
      }
      if (isOther) placed = placeCaptions(next);
      drawnFor = fileCount;
      if (isOther || !room) return draw(view);
      const { scale, offsetX, offsetY } = drawnView;
      if (view.scale === scale && view.offsetX === offsetX && view.offsetY === offsetY && canvas.style.transform === "") return;
      if (isStill || (++framesSince >= MOVING_FRAMES && isMoreInSight(view))) return draw(view);
      const zoomed = view.scale / scale;
      const transform = `matrix(${zoomed}, 0, 0, ${zoomed}, ${view.offsetX - offsetX * zoomed}, ${view.offsetY - offsetY * zoomed})`;
      if (canvas.style.transform === transform) return;
      canvas.style.transform = transform;
      clearTimeout(timer);
      timer = setTimeout(() => {
        isStill = true;
        requestFrame();
      }, STILL_MS);
    },
    noteResized() {
      room = undefined;
    },
    loadFont: () => loadFont(true),
  };
}
